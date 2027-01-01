import { notify } from '../notifications/notify.js';
import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import {
  approveSchema,
  settlementSchema,
  debtBalance,
  billingSettingsSchema,
  manualSchema,
  objectIdSchema,
  partialSchema,
  periodSchema,
  receiptSchema,
  rejectSchema,
  tehranDate,
  type Payment,
} from '@zfr/shared';
import { csrf, principal, requireRole, limitIp } from '../../core/security.js';
import { AppError } from '../../core/errors.js';
import { PrivateFile, User } from '../../core/models.js';
import { listQuery, order, pageResult, search } from '../../core/list.js';
import { BillingPeriod, PaymentModel, Settings } from './models.js';
import {
  applySettlement,
  checkDebt,
  audit,
  checkQuote,
  getSettings,
  lockStudent,
  membership,
  reviewed,
} from './service.js';

const coach = requireRole('coach'),
  student = requireRole('student');
const filters = listQuery.extend({
  debt: objectIdSchema.optional(),
  status: z.enum(['pending', 'approved', 'rejected', 'partial']).optional(),
  method: z.enum(['card', 'cash', 'transfer', 'pos', 'free']).optional(),
});
function invalid(message: string): never {
  throw new AppError(422, 'VALIDATION', message);
}
function alreadyReviewed(): never {
  throw new AppError(409, 'ALREADY_REVIEWED', 'این درخواست قبلاً بررسی شده است.');
}
function checkAmount(amount: number, fee: number, discount: number) {
  if (discount >= fee) invalid('برای معافیت کامل، دوره رایگان ثبت کنید.');
  if (discount && amount + discount !== fee) invalid('جمع واریز و تخفیف باید برابر شهریه باشد.');
  if (amount < fee - discount)
    invalid('مبلغ کمتر از شهریه است. تخفیف یا پرداخت ناقص را انتخاب کنید.');
}
async function payments(query: unknown, studentId?: string) {
  const q = filters.parse(query);
  const scope = studentId ? { studentId } : {};
  const filter = {
    ...scope,
    ...(q.debt ? { _id: q.debt } : {}),
    ...search(q.q, ...(studentId ? ['trackingNo', 'reason'] : ['studentName', 'trackingNo'])),
    ...(q.status ? { status: q.status } : {}),
    ...(q.method ? { method: q.method } : {}),
  };
  const [rows, total, pending] = await Promise.all([
    PaymentModel.find(filter)
      .sort(order(q.sort, 'studentName'))
      .skip((q.page - 1) * 20)
      .limit(20)
      .lean(),
    PaymentModel.countDocuments(filter),
    PaymentModel.countDocuments({ ...scope, status: 'pending' }),
  ]);
  const periods = await BillingPeriod.find({ paymentId: { $in: rows.map((p) => p._id) } }).lean();
  const byPayment = new Map(periods.map((period) => [String(period.paymentId), period]));
  const tracking = rows.map((p) => p.trackingNo).filter(Boolean);
  const duplicates =
    !studentId && tracking.length
      ? await PaymentModel.aggregate([
          { $match: { trackingNo: { $in: tracking } } },
          { $group: { _id: '$trackingNo', count: { $sum: 1 } } },
          { $match: { count: { $gt: 1 } } },
        ])
      : [];
  const parentIds = rows.flatMap((p) => (p.debtId ? [p.debtId] : []));
  const parents = parentIds.length
    ? await PaymentModel.find({ ...scope, _id: { $in: parentIds } })
        .select('paidAt studentId')
        .lean()
    : [];
  const items = rows.map((p) => {
    const period = byPayment.get(String(p._id));
    return {
      id: String(p._id),
      studentId: String(p.studentId),
      studentName: p.studentName,
      status: p.status,
      method: p.method,
      months: p.months,
      amount: p.amount,
      debtId: p.debtId?.toString(),
      debtDate: parents.find((d) => d._id.equals(p.debtId!) && d.studentId.equals(p.studentId))
        ?.paidAt,
      settledAmount: p.settledAmount ?? 0,
      settledAt: p.settledAt?.toISOString(),
      amountDueSnapshot: p.amountDueSnapshot,
      discount: p.discount,
      paidAt: p.paidAt,
      createdAt: p.createdAt.toISOString(),
      trackingNo: p.trackingNo,
      cardLast4: p.cardLast4,
      receiptFileId: p.receiptFileId?.toString(),
      receiptMime: p.receiptMime,
      reviewedAt: p.reviewedAt?.toISOString(),
      reason: period?.reason ?? p.reason,
      ...(!studentId ? { duplicateTracking: duplicates.some((d) => d._id === p.trackingNo) } : {}),
      period: period
        ? { startDate: period.startDate, endDate: period.endDate, kind: period.kind }
        : undefined,
    } as Payment;
  });
  return { ...pageResult(items, total, q.page, 20), pending };
}

export function billingRouter() {
  const r = Router();
  r.get('/settings', coach, async (_req, res) => {
    res.json(await getSettings());
  });
  r.put('/settings', coach, csrf, async (req, res) => {
    const { revision, ...values } = billingSettingsSchema.parse(req.body);
    const updated = await mongoose.connection.transaction(async (session) => {
      const row = await Settings.findOneAndUpdate(
        { key: 'billing', revision },
        { $set: { ...values, revision: revision + 1 } },
        { upsert: revision === 0, returnDocument: 'after', session },
      );
      if (!row)
        throw new AppError(
          409,
          'STALE_SETTINGS',
          'تنظیمات تغییر کرده است. صفحه را تازه‌سازی کنید.',
        );
      await audit(principal(req).user.id, 'billing.settings', String(row._id), session);
      return getSettings(session);
    });
    res.json(updated);
  });
  r.get('/me/membership', student, async (req, res) => {
    res.json(await membership(principal(req).user.id));
  });
  r.get('/students/:id/membership', coach, async (req, res) => {
    const { card, ...summary } = await membership(objectIdSchema.parse(req.params.id));
    void card;
    res.json({ ...summary, card: null });
  });
  r.get('/me/payments', student, async (req, res) => {
    res.json(await payments(req.query, principal(req).user.id));
  });
  r.get('/payments', coach, async (req, res) => {
    res.json(await payments(req.query));
  });
  r.post('/me/payments', student, csrf, limitIp('receipt', 30, 60000), async (req, res) => {
    const studentId = principal(req).user.id,
      b = receiptSchema.parse(req.body);
    const id = await mongoose.connection.transaction(async (session) => {
      const user = await lockStudent(studentId, session);
      const info = await membership(studentId, session);
      const debt = b.debtId
        ? await checkDebt(studentId, b.debtId, b.expectedFee, b.amount, session)
        : null;
      if (debt && (info.settingsRevision !== b.settingsRevision || debt.months !== b.months))
        invalid('اطلاعات واریز تغییر کرده است. صفحه را تازه‌سازی کنید.');
      if (info.pending) throw new AppError(409, 'PENDING_EXISTS', 'یک رسید در انتظار بررسی است.');
      const due = debt ? debtBalance(debt) : checkQuote(info, b);
      if (!info.card) invalid('شماره کارت مقصد هنوز ثبت نشده است.');
      const file = await PrivateFile.findOne({
        _id: b.receiptFileId,
        kind: 'receipt',
        ownerStudentId: studentId,
        uploadedBy: studentId,
      }).session(session);
      if (!file) throw new AppError(404, 'NOT_FOUND', 'رسید پیدا نشد.');
      const [payment] = await PaymentModel.create(
        [
          {
            studentId,
            studentName: user.name,
            amount: b.amount,
            amountDueSnapshot: due,
            months: debt?.months ?? info.months,
            debtId: debt?._id,
            paidAt: b.paidAt,
            trackingNo: b.trackingNo,
            cardLast4: b.cardLast4,
            receiptFileId: file._id,
            receiptMime: file.mime,
            method: 'card',
            status: 'pending',
          },
        ],
        { session },
      );
      const key = String(payment!._id);
      await audit(studentId, 'payment.submitted', key, session);
      const coaches = await User.find({ role: 'coach', status: 'active' })
        .select('_id')
        .session(session);
      for (const c of coaches)
        await notify(
          session,
          c._id,
          'payment.submitted',
          'رسید تازه‌ای از ' + user.name + ' برای بررسی دریافت شد.',
          'receipt:' + key + ':' + c._id,
        );
      return key;
    });
    res.status(201).json({ id, status: 'pending' });
  });
  for (const action of ['approve', 'reject', 'partial'] as const) {
    r.post('/payments/:id/' + action, coach, csrf, async (req, res) => {
      const id = objectIdSchema.parse(req.params.id),
        actor = principal(req).user.id;
      const body =
        action === 'approve'
          ? approveSchema.parse(req.body)
          : action === 'partial'
            ? partialSchema.parse(req.body)
            : rejectSchema.parse(req.body);
      const discount = 'discount' in body ? Number(body.discount) : 0;
      const exception = 'exception' in body && body.exception;
      const status =
        action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : 'partial';
      await mongoose.connection.transaction(async (session) => {
        const payment = await PaymentModel.findOneAndUpdate(
          { _id: id, status: 'pending' },
          {
            $set: {
              status,
              reviewedAt: new Date(),
              reviewedBy: actor,
              reason: body.reason,
              discount,
            },
          },
          { session, returnDocument: 'after' },
        );
        if (!payment) {
          if (await PaymentModel.exists({ _id: id }).session(session)) alreadyReviewed();
          throw new AppError(404, 'NOT_FOUND', 'پرداخت پیدا نشد.');
        }
        if (action !== 'reject') await lockStudent(String(payment.studentId), session);
        if (payment.debtId && action !== 'reject') {
          if (action !== 'approve' || discount)
            invalid('رسید تسویه فقط قابل تأیید بدون تخفیف یا رد است.');
          await applySettlement(payment, actor, session);
          return;
        }
        if (action === 'approve') checkAmount(payment.amount, payment.amountDueSnapshot, discount);
        if (action === 'partial' && payment.amount >= payment.amountDueSnapshot)
          invalid('مبلغ واریز کمتر از شهریه نیست.');
        await reviewed(
          payment,
          actor,
          session,
          action === 'approve' ? 'paid' : exception ? 'exception' : undefined,
        );
      });
      res.json({ id, status });
    });
  }
  r.post('/payments/:id/settle', coach, csrf, async (req, res) => {
    const debtId = objectIdSchema.parse(req.params.id),
      b = settlementSchema.parse(req.body),
      actor = principal(req).user.id;
    const id = await mongoose.connection.transaction(async (session) => {
      const original = await PaymentModel.findById(debtId).select('studentId').session(session);
      if (!original) throw new AppError(404, 'NOT_FOUND', 'پرداخت پیدا نشد.');
      const studentId = String(original.studentId),
        user = await lockStudent(studentId, session);
      if (await PaymentModel.exists({ studentId, status: 'pending' }).session(session))
        throw new AppError(409, 'PENDING_EXISTS', 'ابتدا رسید در صف بررسی را تعیین تکلیف کنید.');
      const debt = await checkDebt(studentId, debtId, b.expectedBalance, b.amount, session);
      const supplement = new PaymentModel({
        studentId,
        studentName: user.name,
        amount: b.amount,
        amountDueSnapshot: b.expectedBalance,
        months: debt.months,
        debtId,
        method: b.method,
        requestId: b.requestId,
        trackingNo: b.trackingNo,
        paidAt: b.paidAt,
        status: 'approved',
        reviewedAt: new Date(),
        reviewedBy: actor,
      });
      await supplement.save({ session });
      await applySettlement(supplement, actor, session);
      return String(supplement._id);
    });
    res.status(201).json({ id });
  });
  r.post('/payments/manual', coach, csrf, async (req, res) => {
    const b = manualSchema.parse(req.body),
      actor = principal(req).user.id;
    const id = await mongoose.connection.transaction(async (session) => {
      const user = await lockStudent(b.studentId, session);
      const due = checkQuote(await membership(b.studentId, session), b);
      if (b.exception) {
        if (b.amount >= due || b.discount) invalid('استثنا فقط برای پرداخت ناقص بدون تخفیف است.');
      } else checkAmount(b.amount, due, b.discount);
      const [payment] = await PaymentModel.create(
        [
          {
            studentId: user._id,
            studentName: user.name,
            amount: b.amount,
            amountDueSnapshot: due,
            months: b.months,
            paidAt: b.paidAt,
            method: b.method,
            requestId: b.requestId,
            trackingNo: b.trackingNo,
            status: b.exception ? 'partial' : 'approved',
            discount: b.discount,
            reason: b.reason,
            reviewedAt: new Date(),
            reviewedBy: actor,
          },
        ],
        { session },
      );
      await reviewed(payment!, actor, session, b.exception ? 'exception' : 'paid');
      return String(payment!._id);
    });
    res.status(201).json({ id });
  });
  r.post('/students/:id/periods', coach, csrf, async (req, res) => {
    const studentId = objectIdSchema.parse(req.params.id),
      actor = principal(req).user.id,
      b = periodSchema.parse(req.body);
    const id = await mongoose.connection.transaction(async (session) => {
      const user = await lockStudent(studentId, session);
      const info = await membership(studentId, session);
      if (info.pending)
        throw new AppError(
          409,
          'PENDING_EXISTS',
          'ابتدا رسید در انتظار بررسی را تعیین تکلیف کنید.',
        );
      if (b.kind === 'exception') {
        const payment = await PaymentModel.findOne({
          _id: b.paymentId,
          studentId,
          status: 'partial',
        }).session(session);
        if (!payment) throw new AppError(404, 'NOT_FOUND', 'پرداخت ناقص پیدا نشد.');
        if (await BillingPeriod.exists({ paymentId: payment._id }).session(session))
          alreadyReviewed();
        await reviewed(payment, actor, session, 'exception', b.reason);
        return String(payment._id);
      }
      const [payment] = await PaymentModel.create(
        [
          {
            studentId,
            studentName: user.name,
            amount: 0,
            amountDueSnapshot: info.fee ?? 0,
            months: b.months,
            method: 'free',
            status: 'approved',
            reason: b.reason,
            paidAt: tehranDate(),
            reviewedBy: actor,
            reviewedAt: new Date(),
            requestId: b.requestId,
          },
        ],
        { session },
      );
      await reviewed(payment!, actor, session, 'free');
      return String(payment!._id);
    });
    res.status(201).json({ id });
  });
  return r;
}
