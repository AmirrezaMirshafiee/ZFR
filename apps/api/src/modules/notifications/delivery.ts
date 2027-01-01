import mongoose, { Schema, model } from 'mongoose';
import type { SmsAdapter } from './sms.js';
import { Notification } from '../training/models.js';
import { tehranDate } from '@zfr/shared';
import { User } from '../../core/models.js';
import { BillingPeriod, MembershipFreeze } from '../billing/models.js';
export const Delivery = model(
  'NotificationDelivery',
  new Schema(
    {
      notificationId: { type: Schema.Types.ObjectId, required: true },
      dedupeKey: { type: String, required: true, unique: true },
      channel: { type: String, default: 'sms' },
      status: {
        type: String,
        enum: ['pending', 'processing', 'sent', 'failed', 'cancelled'],
        default: 'pending',
      },
      attempts: { type: Number, default: 0 },
      error: String,
      providerId: { type: String, select: false },
      nextStatusAt: { type: Date, index: true, sparse: true },
      statusChecks: { type: Number, default: 0 },
    },
    { timestamps: true },
  ),
);
export async function stillEligible(
  payload: {
    userId?: string;
    mobile?: string;
    periodId?: string;
    reminderDate?: string;
    periodEnd?: string;
  },
  now: Date,
) {
  if (!payload.userId) return true;
  const user = await User.exists({
    _id: payload.userId,
    status: 'active',
    ...(payload.mobile ? { mobile: payload.mobile } : {}),
  });
  if (!user) return false;
  if (!payload.periodId) return true;
  if (payload.reminderDate !== tehranDate(now)) return false;
  if (
    await MembershipFreeze.exists({
      studentId: user._id,
      status: 'frozen',
      resumeDate: { $gt: tehranDate(now) },
    })
  )
    return false;
  const latest = await BillingPeriod.findOne({ studentId: user._id }).sort({ endDate: -1 });
  return (
    String(latest?._id) === payload.periodId &&
    latest?.status === 'active' &&
    (!payload.periodEnd || payload.periodEnd === latest.endDate)
  );
}

// A provider accepting the request does not prove that the carrier delivered it.
// This job can only read delivery reports. It never schedules a second send.
export async function checkSmsReports(sms: SmsAdapter, now = new Date()) {
  if (!sms.blockedIds || !sms.available) return;
  const due = await Delivery.find({
    channel: 'sms',
    status: 'sent',
    providerId: { $exists: true },
    nextStatusAt: { $lte: now },
  })
    .select('+providerId')
    .sort({ nextStatusAt: 1 })
    .limit(25)
    .lean();
  if (!due.length) return;
  const blocked = await sms.blockedIds(due.map((job) => job.providerId!));
  for (const job of due) {
    const filter = { _id: job._id, status: 'sent' as const, nextStatusAt: job.nextStatusAt! };
    if (!blocked.has(job.providerId!)) {
      const checks = job.statusChecks + 1;
      const delay = [4, 10][checks - 1];
      await Delivery.updateOne(
        filter,
        {
          $inc: { statusChecks: 1 },
          ...(delay
            ? { $set: { nextStatusAt: new Date(now.valueOf() + delay * 60000) } }
            : { $unset: { nextStatusAt: 1 } }),
        },
        { timestamps: false },
      );
      continue;
    }
    await mongoose.connection.transaction(async (session) => {
      const changed = await Delivery.updateOne(
        filter,
        { $set: { status: 'failed', error: 'OPERATOR_BLOCKED' }, $unset: { nextStatusAt: 1 } },
        { session },
      );
      if (!changed.modifiedCount) return;
      const coaches = await User.find({ role: 'coach', status: 'active', archivedAt: null })
        .select('_id')
        .session(session);
      for (const coach of coaches)
        await Notification.updateOne(
          { dedupeKey: 'sms-blocked:' + job._id + ':' + coach._id },
          {
            $setOnInsert: {
              userId: coach._id,
              type: 'sms.failed',
              message:
                'اپراتور یک پیامک تیم ظفر را مسدود کرد. جزئیات را در «ارسال‌های ناموفق» ببینید.',
            },
          },
          { upsert: true, session },
        );
    });
  }
}
