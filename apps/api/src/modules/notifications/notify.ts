import { AsyncLocalStorage } from 'node:async_hooks';
import { notificationMessages } from '../settings/studio.js';
import { Preference, Subscription } from './push.js';
import type { ClientSession, Types } from 'mongoose';
import { Notification } from '../training/models.js';
import { Delivery } from './delivery.js';
import { enqueue } from '../../core/jobs/outbox.js';
// Scope the preview policy to this request/job, including nested transactions.
// In particular, never leave a preview SMS in the queue for a later full worker.
const panelOnly = new AsyncLocalStorage<boolean>();
export function withPanelNotifications<T>(run: () => T): T {
  return panelOnly.run(true, run);
}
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
    periodEnd?: string;
  },
  versionId?: Types.ObjectId,
  recipientName = sms?.name,
) {
  const messages = await notificationMessages(session);
  const custom = Object.hasOwn(messages, type)
    ? messages[type as keyof typeof messages]
    : undefined;
  if (custom)
    message = custom.replace(/\{(name|message)\}/g, (_, field) =>
      field === 'name' ? recipientName || 'شاگرد' : message,
    );
  const result = await Notification.updateOne(
    { dedupeKey: key },
    { $setOnInsert: { userId, type, message, versionId } },
    { session, upsert: true },
  );
  if (!result.upsertedId || panelOnly.getStore()) return;
  const prefs = await Preference.findOne({ userId }).session(session);
  const reminder = sms?.periodId
    ? { periodId: sms.periodId, reminderDate: sms.reminderDate, periodEnd: sms.periodEnd }
    : {};
  if (prefs?.push) {
    const devices = await Subscription.find({ userId, expiresAt: { $gt: new Date() } })
      .select('_id')
      .session(session);
    for (const device of devices) {
      const pushKey = 'push:' + key + ':' + device._id;
      await Delivery.create(
        [{ notificationId: result.upsertedId, dedupeKey: pushKey, channel: 'push' }],
        { session },
      );
      await enqueue(
        'push.notification',
        {
          userId: String(userId),
          notificationId: String(result.upsertedId),
          deviceId: String(device._id),
          ...reminder,
        },
        pushKey,
        session,
      );
    }
  }
  if (!sms || prefs?.sms === false) return;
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
      ...reminder,
    },
    dedupeKey,
    session,
  );
}
