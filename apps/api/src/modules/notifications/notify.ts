import type { ClientSession, Types } from 'mongoose';
import { Notification } from '../training/models.js';
import { Delivery } from './delivery.js';
import { enqueue } from '../../core/jobs/outbox.js';
export async function notify(
  session: ClientSession,
  userId: Types.ObjectId,
  type: string,
  message: string,
  key: string,
  sms?: {
    mobile: string;
    name: string;
    template: string;
    periodId?: string;
    reminderDate?: string;
  },
  versionId?: Types.ObjectId,
) {
  const result = await Notification.updateOne(
    { dedupeKey: key },
    { $setOnInsert: { userId, type, message, versionId } },
    { session, upsert: true },
  );
  if (!result.upsertedId || !sms) return;
  const dedupeKey = 'sms:' + key;
  await Delivery.create([{ notificationId: result.upsertedId, dedupeKey }], { session });
  await enqueue(
    'sms.notification',
    {
      mobile: sms.mobile,
      template: sms.template,
      parameters: { name: sms.name },
      userId: String(userId),
      // Mixed BSON payloads serialize undefined values as null. Only reminders have these keys.
      ...(sms.periodId ? { periodId: sms.periodId, reminderDate: sms.reminderDate } : {}),
    },
    dedupeKey,
    session,
  );
}
