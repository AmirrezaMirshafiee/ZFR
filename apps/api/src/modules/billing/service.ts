import type { ClientSession } from 'mongoose';
import {
  membershipState,
  debtBalance,
  formatToman,
  nextPeriod,
  tehranDate,
  type BillingSettings,
  type Membership,
  type Freeze,
} from '@zfr/shared';
import { AppError } from '../../core/errors.js';
import { User, Audit } from '../../core/models.js';
import { notify } from '../notifications/notify.js';
import { StudentProfile } from '../students/models.js';
import { AccessGrant, Version } from '../training/models.js';
import { BillingPeriod, MembershipFreeze, PaymentModel, Settings } from './models.js';

export async function getSettings(session: ClientSession | null = null): Promise<BillingSettings> {
  const current = await Settings.findOne({ key: 'billing' }).session(session).lean();
  return {
    revision: current?.revision ?? 0,
    defaultFee: current?.defaultFee ?? null,
    card: (current?.card ?? null) as BillingSettings['card'],
  };
}
// Serialize publication and renewal for this student even when neither has a prior grant.
export async function lockStudent(studentId: string, session: ClientSession) {
  const student = await User.findOneAndUpdate(
    { _id: studentId, role: 'student', status: { $ne: 'archived' } },
    { $inc: { billingRevision: 1 } },
    { session, returnDocument: 'after', timestamps: false },
  );
  if (!student) throw new AppError(404, 'NOT_FOUND', 'شاگرد فعال یا قابل ویرایش پیدا نشد.');
  return student;
}
export async function membership(
  studentId: string,
  session: ClientSession | null = null,
  today = tehranDate(),
): Promise<Membership> {
  const profile = await StudentProfile.findOne({ userId: studentId }).session(session);
  if (!profile) throw new AppError(404, 'NOT_FOUND', 'پروفایل شاگرد پیدا نشد.');
  const settings = await getSettings(session);
  const period = await BillingPeriod.findOne({ studentId }).sort({ endDate: -1 }).session(session);
  const history = await MembershipFreeze.find({ studentId })
    .sort({ createdAt: -1, _id: -1 })
    .session(session)
    .lean();
  const freezes: Freeze[] = history.map((row) => ({
    id: String(row._id),
    requestedBy: row.requestedBy,
    requestedOn: row.requestedOn,
    status:
      row.open && row.dueOn <= today
        ? row.status === 'pending'
          ? 'expired'
          : 'completed'
        : row.status,
    resumeDate: row.resumeDate,
    reason: row.reason,
    response: row.response ?? '',
    startedOn: row.startedOn ?? null,
    closedOn: row.closedOn ?? null,
    days: row.days,
  }));
  const current = await BillingPeriod.exists({
    studentId,
    startDate: { $lte: today },
    endDate: { $gte: today },
    status: 'active',
  }).session(session);
  const through = period?.endDate ?? null,
    months = profile.defaultDuration;
  const pending = !!(await PaymentModel.exists({ studentId, status: 'pending' }).session(session));
  const outstanding = await PaymentModel.find({ studentId, status: 'partial' })
    .sort({ paidAt: 1, _id: 1 })
    .session(session);
  const extended = new Set(
    (
      await BillingPeriod.distinct('paymentId', {
        studentId,
        paymentId: { $in: outstanding.map((p) => p._id) },
      }).session(session)
    ).map(String),
  );
  return {
    debts: outstanding
      .map((p) => ({
        id: String(p._id),
        paidAt: p.paidAt,
        months: p.months,
        balance: debtBalance(p),
        extended: extended.has(String(p._id)),
      }))
      .filter((d) => d.balance > 0),
    freezes,
    canFreeze: !!current && !freezes.some((f) => f.status === 'pending' || f.status === 'frozen'),
    status: freezes.some((f) => f.status === 'frozen') ? 'frozen' : membershipState(today, through),
    through,
    months,
    fee: profile.feeOverride ?? settings.defaultFee,
    settingsRevision: settings.revision,
    card: settings.card,
    next: nextPeriod(today, through, months),
    pending,
  };
}
export function checkQuote(
  info: Membership,
  body: { expectedFee: number; months: number; settingsRevision: number },
) {
  if (info.pending) throw new AppError(409, 'PENDING_EXISTS', 'یک رسید در انتظار بررسی است.');
  if (info.fee === null || info.fee === 0)
    throw new AppError(422, 'NO_FEE', 'برای این شاگرد شهریه قابل پرداخت تعیین نشده است.');
  if (
    info.fee !== body.expectedFee ||
    info.months !== body.months ||
    info.settingsRevision !== body.settingsRevision
  )
    throw new AppError(409, 'STALE_FEE', 'شرایط دوره تغییر کرده است. صفحه را تازه‌سازی کنید.');
  return info.fee;
}
export async function audit(
  actorId: string,
  action: string,
  target: string,
  session: ClientSession,
) {
  await Audit.create([{ actorId, action, target }], { session });
}
type RecordOfPayment = InstanceType<typeof PaymentModel>;
export async function startPeriod(
  payment: RecordOfPayment,
  kind: 'paid' | 'free' | 'exception',
  actorId: string,
  session: ClientSession,
  reason = payment.reason,
) {
  const { studentId, months } = payment;
  const last = await BillingPeriod.findOne({ studentId }).sort({ endDate: -1 }).session(session);
  const dates = nextPeriod(tehranDate(), last?.endDate ?? null, months);
  const [period] = await BillingPeriod.create(
    [
      {
        studentId,
        ...dates,
        kind,
        reason,
        createdBy: actorId,
        paymentId: payment._id,
        discount: payment.discount,
        amountDue: kind === 'free' ? 0 : payment.amountDueSnapshot - payment.discount,
      },
    ],
    { session },
  );
  if (
    !(await MembershipFreeze.exists({
      studentId,
      status: 'frozen',
      resumeDate: { $gt: tehranDate() },
    }).session(session))
  )
    await unlockPrograms(studentId, period!._id, dates.startDate, payment.studentName, session);
  await audit(actorId, 'membership.' + kind, String(period!._id), session);
  return dates;
}
export async function unlockPrograms(
  studentId: import('mongoose').Types.ObjectId,
  periodId: import('mongoose').Types.ObjectId,
  from: string,
  studentName: string,
  session: ClientSession,
) {
  // Use the immutable published snapshot. Draft edits must not change renewal eligibility.
  const versions = await Version.find({
    studentId,
    status: 'published',
    'snapshot.endDate': { $gte: from },
  })
    .select('_id number')
    .session(session);
  if (versions.length) {
    const existing = await AccessGrant.find({
      studentId,
      versionId: { $in: versions.map((v) => v._id) },
    })
      .distinct('versionId')
      .session(session);
    const covered = new Set(existing.map(String));
    const unlocked = versions.filter((v) => !covered.has(String(v._id)));
    if (unlocked.length) {
      await AccessGrant.insertMany(
        unlocked.map((v) => ({ studentId, versionId: v._id, billingPeriodId: periodId })),
        { session },
      );
      // Publication may have finished while the program was locked. Reuse its
      // notification key so a delayed worker cannot send a second alert or SMS.
      for (const v of unlocked)
        await notify(
          session,
          studentId,
          'program.published',
          `نسخه ${v.number} برنامه تمرینی شما اکنون در دسترس است.`,
          `published:${v._id}`,
          undefined,
          v._id,
          studentName,
        );
    }
  }
}
export async function reviewed(
  payment: RecordOfPayment,
  actorId: string,
  session: ClientSession,
  kind?: 'paid' | 'free' | 'exception',
  reason?: string,
) {
  const student = await User.findById(payment.studentId).session(session).orFail();
  if (kind) await startPeriod(payment, kind, actorId, session, reason);
  const result = kind === 'exception' ? 'exception' : kind === 'free' ? 'free' : payment.status;
  const message = kind
    ? 'عضویت شما تمدید شد. جزئیات دوره را در بخش پرداخت ببینید.'
    : payment.status === 'rejected'
      ? 'رسید شما رد شد. دلیل را در بخش پرداخت ببینید.'
      : 'پرداخت ناقص ثبت شد. عضویت تمدید نشد. با مربی تماس بگیرید.';
  await audit(actorId, 'payment.' + result, String(payment._id), session);
  await notify(
    session,
    student._id,
    'payment.' + result,
    message,
    'payment:' + payment._id + ':' + result,
    student.status === 'active'
      ? {
          mobile: student.mobile,
          name: student.name,
          template: kind
            ? 'payment-approved'
            : payment.status === 'rejected'
              ? 'payment-rejected'
              : 'payment-partial',
        }
      : undefined,
  );
}

export async function checkDebt(
  studentId: string,
  debtId: string,
  expected: number,
  amount: number,
  session: ClientSession,
) {
  const debt = await PaymentModel.findOne({
    _id: debtId,
    studentId,
    status: 'partial',
    debtId: null,
  }).session(session);
  if (!debt || expected !== debtBalance(debt))
    throw new AppError(
      409,
      'STALE_DEBT',
      'ماندهٔ بدهی تغییر کرده یا تسویه شده است. صفحه را تازه‌سازی کنید.',
    );
  if (amount > expected)
    throw new AppError(422, 'OVERPAYMENT', 'مبلغ پرداخت نباید بیشتر از ماندهٔ بدهی باشد.');
  return debt;
}
// The supplemental payment is a separate cash flow. Only its parent can issue a period.
export async function applySettlement(
  payment: RecordOfPayment,
  actor: string,
  session: ClientSession,
) {
  const debt = await checkDebt(
    String(payment.studentId),
    String(payment.debtId),
    payment.amountDueSnapshot,
    payment.amount,
    session,
  );
  debt.settledAmount = (debt.settledAmount ?? 0) + payment.amount;
  const balance = debtBalance(debt);
  const activate =
    !balance && !(await BillingPeriod.exists({ paymentId: debt._id }).session(session));
  if (!balance) {
    debt.status = 'approved';
    debt.settledAt = new Date();
  }
  await debt.save({ session });
  if (activate) await startPeriod(debt, 'paid', actor, session, 'تسویه کامل شهریه');
  await audit(actor, 'payment.settlement', String(payment._id), session);
  const message = balance
    ? 'پرداخت تکمیلی ثبت شد. ماندهٔ بدهی ' + formatToman(balance) + ' است.'
    : activate
      ? 'بدهی تسویه و دورهٔ شما فعال شد.'
      : 'بدهی دورهٔ قبلی تسویه شد. تاریخ عضویت تغییر نکرد.';
  await notify(
    session,
    payment.studentId,
    'payment.settlement',
    message,
    'settlement:' + payment._id,
  );
}
