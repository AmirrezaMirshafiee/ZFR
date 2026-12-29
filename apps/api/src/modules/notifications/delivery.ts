import { Schema, model } from 'mongoose';
import { tehranDate } from '@zfr/shared';
import { User } from '../../core/models.js';
import { BillingPeriod } from '../billing/models.js';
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
    },
    { timestamps: true },
  ),
);
export async function stillEligible(
  payload: { userId?: string; mobile?: string; periodId?: string; reminderDate?: string },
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
  const latest = await BillingPeriod.findOne({ studentId: user._id }).sort({ endDate: -1 });
  return String(latest?._id) === payload.periodId && latest?.status === 'active';
}
