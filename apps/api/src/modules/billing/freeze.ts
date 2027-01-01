import mongoose, { type ClientSession } from 'mongoose';
import { Router, type Request } from 'express';
import {
  addDays,
  formatPersianDate,
  freezeDays,
  freezeSchema,
  freezeDecision,
  objectIdSchema,
  tehranDate,
} from '@zfr/shared';
import { MembershipFreeze, BillingPeriod } from './models.js';
import { audit, lockStudent, unlockPrograms } from './service.js';
import { AppError } from '../../core/errors.js';
import { User } from '../../core/models.js';
import { csrf, requireRole, limitIp, principal } from '../../core/security.js';
import { Notification } from '../training/models.js';
import { WorkoutLog } from '../training/workout-model.js';
import { notify } from '../notifications/notify.js';

type Hold = InstanceType<typeof MembershipFreeze>;
const conflict = () =>
  new AppError(
    409,
    'FREEZE_CHANGED',
    'وضعیت عضویت یا درخواست تغییر کرده است. اطلاعات را تازه‌سازی کنید.',
  );
const activeTerm = (studentId: string, today: string) => ({
  studentId,
  status: 'active' as const,
  startDate: { $lte: today },
  endDate: { $gte: today },
});
export function currentFreeze(
  studentId: string,
  today: string,
  session: ClientSession | null = null,
) {
  return MembershipFreeze.findOne({ studentId, status: 'frozen', resumeDate: { $gt: today } })
    .select('resumeDate startedOn')
    .session(session)
    .lean();
}

// The current period gains the credited days. Move any prepaid periods together,
// from the far end first on extension, so their unique start dates never collide.
async function shift(row: Hold, days: number, session: ClientSession) {
  if (!days) return;
  const term = await BillingPeriod.findOne({ _id: row.periodId, studentId: row.studentId }).session(
    session,
  );
  if (!term) throw conflict();
  const later = await BillingPeriod.find({
    studentId: row.studentId,
    startDate: { $gt: term.startDate },
  })
    .sort({ startDate: days > 0 ? -1 : 1 })
    .session(session);
  for (const p of later) {
    p.startDate = addDays(p.startDate, days);
    p.endDate = addDays(p.endDate, days);
    await p.save({ session });
  }
  term.endDate = addDays(term.endDate, days);
  await term.save({ session });
}
async function begin(row: Hold, today: string, session: ClientSession) {
  if (
    row.resumeDate <= today ||
    !(await BillingPeriod.exists({
      _id: row.periodId,
      ...activeTerm(String(row.studentId), today),
    }).session(session))
  )
    throw conflict();
  row.status = 'frozen';
  row.startedOn = today;
  row.days = freezeDays(today, row.resumeDate);
  row.dueOn = row.resumeDate;
  await shift(row, row.days, session);
  // Keep every completed set. Wall time during a freeze must not count as exercise.
  const logs = await WorkoutLog.find({
    studentId: row.studentId,
    open: true,
    runningSince: { $ne: null },
  }).session(session);
  const now = Date.now();
  for (const log of logs) {
    log.elapsedMs += Math.max(0, now - log.runningSince!.getTime());
    log.set('runningSince', null);
    log.revision++;
    await log.save({ session });
  }
  await notify(
    session,
    row.studentId,
    'membership.frozen',
    'عضویت شما تا روز بازگشت در ' +
      formatPersianDate(row.resumeDate) +
      ' فریز شد. اعتبار این روزها محفوظ است.',
    'freeze:start:' + row.id,
  );
}
async function end(row: Hold, today: string, early: boolean, session: ClientSession) {
  if (early) {
    const used = freezeDays(row.startedOn!, today);
    await shift(row, used - row.days, session);
    row.days = used;
  }
  row.open = false;
  row.closedOn = early ? today : row.resumeDate;
  row.status = early ? 'resumed' : 'completed';
  const person = await User.findById(row.studentId).session(session);
  const period = await BillingPeriod.findOne(
    activeTerm(String(row.studentId), row.closedOn),
  ).session(session);
  if (person && person.status !== 'archived' && period) {
    await unlockPrograms(row.studentId, period._id, row.closedOn, person.name, session);
    await notify(
      session,
      row.studentId,
      'membership.resumed',
      'فریز عضویت از ' +
        formatPersianDate(row.closedOn) +
        ' پایان یافت. ' +
        row.days.toLocaleString('fa-IR') +
        ' روز به اعتبار دوره اضافه شد.',
      'freeze:end:' + row.id,
    );
  }
}
async function alertCoach(row: Hold, name: string, session: ClientSession) {
  const coaches = await User.find({ role: 'coach', status: 'active' })
    .select('_id')
    .session(session);
  const message =
    row.status === 'pending'
      ? 'درخواست فریز تا ' + formatPersianDate(row.resumeDate)
      : row.status === 'withdrawn'
        ? 'لغو درخواست فریز'
        : 'بازگشت زودتر از فریز';
  if (coaches.length)
    await Notification.insertMany(
      coaches.map((c) => ({
        studentId: row.studentId,
        userId: c._id,
        type: 'membership.freeze',
        message: name + ' · ' + message,
        dedupeKey: 'freeze:' + row.id + ':' + row.status + ':' + c._id,
      })),
      { session },
    );
}
// Also run on first access after midnight so a stopped worker cannot prolong a hold.
export async function finishDueFreezes(today = tehranDate(), studentId?: string) {
  const due = MembershipFreeze.find({
    open: true,
    dueOn: { $lte: today },
    ...(studentId ? { studentId } : {}),
  })
    .select('_id studentId')
    .lean()
    .cursor();
  for await (const candidate of due) {
    await mongoose.connection.transaction(async (session) => {
      await User.updateOne(
        { _id: candidate.studentId },
        { $inc: { billingRevision: 1 } },
        { timestamps: false, session },
      );
      const row = await MembershipFreeze.findOne({
        _id: candidate._id,
        open: true,
        dueOn: { $lte: today },
      }).session(session);
      if (!row) return;
      if (row.status === 'frozen') await end(row, today, false, session);
      else {
        row.open = false;
        row.status = 'expired';
        row.closedOn = row.dueOn;
      }
      await row.save({ session });
      await audit(
        String(row.studentId),
        'membership.freeze.' + row.status,
        String(row._id),
        session,
      );
    });
  }
}
export function freezeRouter() {
  const r = Router();
  r.use('/me', async (req, _res, next) => {
    const { user } = principal(req);
    if (
      user.role === 'student' &&
      req.method === 'GET' &&
      (['/dashboard', '/membership', '/programs'].includes(req.path) ||
        req.path.startsWith('/versions/'))
    )
      await finishDueFreezes(tehranDate(), user.id);
    next();
  });
  r.get('/students/:id/membership', requireRole('coach'), async (req, _res, next) => {
    await finishDueFreezes(tehranDate(), objectIdSchema.parse(req.params.id));
    next();
  });
  for (const role of ['student', 'coach'] as const) {
    const self = role === 'student',
      path = self ? '/me/freezes' : '/students/:id/freezes';
    const owner = (req: Request) =>
      self ? principal(req).user.id : objectIdSchema.parse(req.params.id);
    const guard = [requireRole(role), csrf, limitIp('membership-freeze', 40, 60000)];
    r.post(path, ...guard, async (req, res) => {
      const studentId = owner(req),
        actor = principal(req).user.id,
        today = tehranDate(),
        body = freezeSchema.parse(req.body);
      await finishDueFreezes(today, studentId);
      await mongoose.connection.transaction(async (session) => {
        const learner = await lockStudent(studentId, session);
        const period = await BillingPeriod.findOne(activeTerm(studentId, today)).session(session);
        if (!period)
          throw new AppError(409, 'NO_ACTIVE_TERM', 'فقط دورهٔ فعال را می‌توان فریز کرد.');
        if (await MembershipFreeze.exists({ studentId, open: true }).session(session))
          throw conflict();
        const row = new MembershipFreeze({
          ...body,
          periodId: period._id,
          studentId,
          requestedBy: role,
          requestedOn: today,
          open: true,
          status: 'pending',
          dueOn: period.endDate < body.resumeDate ? addDays(period.endDate, 1) : body.resumeDate,
        });
        if (self) await alertCoach(row, learner.name, session);
        else await begin(row, today, session);
        await row.save({ session });
        await audit(actor, 'membership.freeze.' + row.status, String(row._id), session);
      });
      res.sendStatus(204);
    });
    r.put(path, ...guard, async (req, res) => {
      const studentId = owner(req),
        actor = principal(req).user.id,
        today = tehranDate(),
        body = freezeDecision.parse(req.body);
      if (self ? !['withdraw', 'resume'].includes(body.action) : body.action === 'withdraw')
        throw new AppError(403, 'FORBIDDEN', 'این عملیات برای نقش شما مجاز نیست.');
      await finishDueFreezes(today, studentId);
      await mongoose.connection.transaction(async (session) => {
        const learner = await lockStudent(studentId, session);
        const row = await MembershipFreeze.findOne({
          _id: body.id,
          studentId,
          open: true,
          dueOn: { $gt: today },
          status: body.action === 'resume' ? 'frozen' : 'pending',
        }).session(session);
        if (!row) throw conflict();
        if (body.action === 'approve') await begin(row, today, session);
        else if (body.action === 'resume') await end(row, today, true, session);
        else {
          row.open = false;
          row.closedOn = today;
          if (body.action === 'reject') {
            row.status = 'rejected';
            row.response = body.response;
            await notify(
              session,
              row.studentId,
              'membership.freezeRejected',
              'درخواست فریز شما رد شد. دلیل را در بخش عضویت ببینید.',
              'freeze:reject:' + row.id,
            );
          } else row.status = 'withdrawn';
        }
        await row.save({ session });
        if (self) await alertCoach(row, learner.name, session);
        await audit(actor, 'membership.freeze.' + row.status, String(row._id), session);
      });
      res.sendStatus(204);
    });
  }
  return r;
}
