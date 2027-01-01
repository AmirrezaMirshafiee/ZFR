import {
  membershipState,
  tehranDate,
  trainingItems,
  type ProgramInput,
  type PaymentStatus,
  type StudentDashboard,
} from '@zfr/shared';
import { WorkoutLog } from './workout-model.js';
import { Session } from '../../core/models.js';
import { MembershipFreeze, PaymentModel } from '../billing/models.js';
import { AccessGrant, BillingPeriod, Notification, Version } from './models.js';
import { AppError } from '../../core/errors.js';

const span = (start: string, end: string) =>
  Math.max(0, 1 + (Date.parse(end) - Date.parse(start)) / 86400000);
export async function dashboard(studentId: string, sessionId: string): Promise<StudentDashboard> {
  const today = tehranDate();
  const [ids, period, last, payment, notices, session] = await Promise.all([
    AccessGrant.distinct('versionId', { studentId }),
    BillingPeriod.findOne({ studentId, startDate: { $lte: today }, endDate: { $gte: today } })
      .sort({ endDate: -1 })
      .lean(),
    BillingPeriod.findOne({ studentId }).sort({ endDate: -1 }).lean(),
    PaymentModel.findOne({ studentId })
      .sort({ createdAt: -1, _id: -1 })
      .select('status method reason')
      .lean(),
    Notification.find({ userId: studentId })
      .sort({ createdAt: -1 })
      .limit(3)
      .select('type message createdAt')
      .lean(),
    Session.findOne({ _id: sessionId, userId: studentId }).select('expiresAt').lean(),
  ]);
  if (!session) throw new AppError(401, 'UNAUTHENTICATED', 'دوباره وارد حساب شوید.');
  const current = { studentId, status: 'published', 'snapshot.endDate': { $gte: today } };
  const accessible = { ...current, _id: { $in: ids }, 'snapshot.startDate': { $lte: today } };
  const findPlan = (forToday: boolean) =>
    Version.findOne({ ...accessible, ...(forToday ? { 'snapshot.days.date': today } : {}) })
      .sort({ publishedAt: -1, _id: -1 })
      .select('snapshot number')
      .lean();
  const [scheduled, locked, extended, unfinished, credits] = await Promise.all([
    findPlan(true),
    Version.exists({ ...current, _id: { $nin: ids } }),
    payment?.status === 'partial'
      ? BillingPeriod.exists({ studentId, paymentId: payment._id })
      : null,
    period?.status === 'active'
      ? WorkoutLog.find({ studentId, open: true, versionId: { $in: ids } })
          .sort({ updatedAt: -1 })
          .select('versionId dayId dayTitle runningSince')
          .lean()
      : [],
    period
      ? MembershipFreeze.find({ studentId, periodId: period._id, days: { $gt: 0 } })
          .select('days status resumeDate')
          .lean()
      : [],
  ]);
  const hold = credits.find((row) => row.status === 'frozen' && row.resumeDate > today);
  // Credited dates move the end of the period but are never days of training.
  const creditedDays = credits.reduce((sum, row) => sum + row.days, 0);
  const available =
    !hold && unfinished.length
      ? new Set(
          (
            await Version.distinct('_id', {
              ...accessible,
              _id: { $in: unfinished.map((w) => w.versionId) },
            })
          ).map(String),
        )
      : new Set<string>();
  const resume = unfinished.find((w) => available.has(String(w.versionId)));
  const plan = scheduled ?? (await findPlan(false));
  const snapshot = plan?.snapshot as ProgramInput | undefined;
  const index = snapshot?.days.findIndex((day) => day.date === today) ?? -1;
  const day = snapshot?.days[index];
  const through = last?.endDate ?? null;
  const start = period?.startDate ?? null;
  const offlineUntil = snapshot
    ? Math.min(
        session.expiresAt.valueOf(),
        Date.parse(snapshot.endDate + 'T23:59:59.999+03:30'),
        Date.now() + 7 * 86400000,
      )
    : 0;
  return {
    today,
    resume: resume
      ? {
          versionId: String(resume.versionId),
          dayId: resume.dayId,
          title: resume.dayTitle,
          running: !!resume.runningSince,
        }
      : null,
    membership: {
      status: hold ? 'frozen' : membershipState(today, through),
      resumeDate: hold?.resumeDate ?? null,
      through,
      started: start,
      kind: period?.kind ?? null,
      remaining: through ? span(hold?.resumeDate ?? today, through) : 0,
      total: start && through ? Math.max(0, span(start, through) - creditedDays) : 0,
    },
    active:
      plan && snapshot
        ? {
            id: String(plan._id),
            title: snapshot.title,
            number: plan.number,
            day: day
              ? {
                  title: day.title,
                  date: day.date,
                  isRest: day.isRest,
                  count: trainingItems(day).length,
                  index,
                }
              : null,
          }
        : null,
    locked: Boolean(locked),
    offlineUntil,
    payment: payment
      ? {
          status: payment.status as PaymentStatus,
          reason: payment.status === 'rejected' ? (payment.reason ?? '') : '',
          free: payment.method === 'free',
          extended: !!extended,
        }
      : null,
    notices: notices.map((n) => ({
      id: String(n._id),
      type: n.type!,
      message: n.message!,
      createdAt: n.createdAt.toISOString(),
    })),
  };
}
