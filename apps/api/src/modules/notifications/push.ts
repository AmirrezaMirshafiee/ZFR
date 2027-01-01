import { Router } from 'express';
import { Schema, model } from 'mongoose';
import * as webpush from 'web-push';
import { z } from 'zod';
import { objectIdSchema, preferenceSchema } from '@zfr/shared';
import type { Config } from '../../core/config.js';
import { Session, User } from '../../core/models.js';
import { csrf, principal, limitIp, requireRole } from '../../core/security.js';
import { AppError } from '../../core/errors.js';
import { stillEligible } from './delivery.js';

export const Preference = model(
  'NotificationPreference',
  new Schema(
    {
      userId: { type: Schema.Types.ObjectId, required: true, unique: true },
      push: { type: Boolean, default: false },
      sms: { type: Boolean, default: true },
    },
    { timestamps: true },
  ),
);
export const Subscription = model(
  'PushSubscription',
  new Schema(
    {
      userId: { type: Schema.Types.ObjectId, required: true, index: true },
      sessionId: { type: Schema.Types.ObjectId, required: true, unique: true },
      endpoint: { type: String, required: true, unique: true },
      keys: { auth: { type: String, required: true }, p256dh: { type: String, required: true } },
      expiresAt: { type: Date, required: true, expires: 0 },
    },
    { timestamps: true },
  ),
);

// The worker must only make outbound requests to known browser push services.
const endpoint = z
  .url()
  .max(2048)
  .refine((raw) => {
    if (!URL.canParse(raw)) return false;
    const u = new URL(raw);
    return (
      u.protocol === 'https:' &&
      !u.username &&
      !u.password &&
      !u.port &&
      !u.hash &&
      u.pathname.length > 1 &&
      [
        'fcm.googleapis.com',
        'updates.push.services.mozilla.com',
        'web.push.apple.com',
        'notify.windows.com',
      ].some(
        (domain) =>
          u.hostname === domain ||
          ((domain === 'notify.windows.com' || domain === 'web.push.apple.com') &&
            u.hostname.endsWith('.' + domain)),
      )
    );
  });
const subscription = z.strictObject({
  endpoint,
  keys: z.strictObject({
    auth: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
    p256dh: z.string().regex(/^[A-Za-z0-9_-]{87}$/),
  }),
});
export function pushRouter(config: Config) {
  const r = Router();
  const role = requireRole('coach', 'student');
  const publicKey = config.VAPID_PUBLIC_KEY || null;
  r.get('/me/notification-preferences', role, async (req, res) => {
    const { user, sessionId } = principal(req);
    const [prefs, device] = await Promise.all([
      Preference.findOne({ userId: user.id }),
      Subscription.exists({ userId: user.id, sessionId }),
    ]);
    res.json({
      push: prefs?.push ?? false,
      sms: prefs?.sms ?? true,
      subscribed: !!device,
      publicKey,
    });
  });
  r.put('/me/notification-preferences', role, csrf, async (req, res) => {
    const userId = principal(req).user.id;
    const values = preferenceSchema.parse(req.body);
    await Preference.updateOne({ userId }, { $set: values }, { upsert: true });
    res.status(204).end();
  });
  r.post('/push/subscriptions', role, csrf, limitIp('push', 30, 60000), async (req, res) => {
    const data = subscription.parse(req.body);
    if (!publicKey)
      throw new AppError(503, 'PUSH_DISABLED', 'کلیدهای اعلان مرورگر تنظیم نشده‌اند.');
    const { user, sessionId } = principal(req);
    const session = await Session.findOne({ _id: sessionId, userId: user.id });
    if (!session) throw new AppError(401, 'UNAUTHENTICATED', 'دوباره وارد شوید.');
    await Subscription.findOneAndUpdate(
      { endpoint: data.endpoint, userId: user.id },
      { $set: { ...data, sessionId, expiresAt: session.expiresAt } },
      { upsert: true },
    );
    await Preference.updateOne({ userId: user.id }, { $set: { push: true } }, { upsert: true });
    res.status(201).json({ subscribed: true });
  });
  r.delete('/push/subscriptions', role, csrf, async (req, res) => {
    const { user, sessionId } = principal(req);
    await Subscription.deleteOne({ sessionId, userId: user.id });
    res.status(204).end();
  });
  return r;
}

export type PushSender = (
  device: webpush.PushSubscription,
  data: string,
  ttl: number,
) => Promise<void>;
export function createPushSender(config: Config): PushSender {
  return async (device, data, ttl) => {
    const {
      VAPID_PUBLIC_KEY: publicKey,
      VAPID_PRIVATE_KEY: privateKey,
      VAPID_SUBJECT: subject,
    } = config;
    if (!publicKey || !privateKey || !subject) throw new Error('PUSH_DISABLED');
    await webpush.sendNotification(device, data, {
      TTL: ttl,
      timeout: 10000,
      vapidDetails: { subject, publicKey, privateKey },
    });
  };
}
const pushJob = z.object({
  userId: objectIdSchema,
  deviceId: objectIdSchema,
  notificationId: objectIdSchema,
  periodId: objectIdSchema.optional(),
  reminderDate: z.string().optional(),
  periodEnd: z.string().optional(),
});
export async function sendPush(input: unknown, now: Date, send: PushSender) {
  const job = pushJob.parse(input);
  const { userId, deviceId } = job;
  const device = await Subscription.findOne({
    _id: deviceId,
    userId,
    expiresAt: { $gt: now },
  }).lean();
  if (!device || !(await Preference.exists({ userId, push: true }))) return false;
  const session = await Session.findOne({ _id: device.sessionId, userId, expiresAt: { $gt: now } });
  if (
    !session ||
    !(await User.exists({
      _id: userId,
      authVersion: session.authVersion,
      status: 'active',
      archivedAt: null,
    }))
  )
    return false;
  if (!(await stillEligible(job, now))) return false;
  const target = subscription.parse({ endpoint: device.endpoint, keys: device.keys });
  // No message text, amount, name, or workout data goes on the lock screen.
  try {
    await send(
      target,
      JSON.stringify({ tag: job.notificationId }),
      Math.max(0, Math.min(300, Math.floor((device.expiresAt.valueOf() - now.valueOf()) / 1000))),
    );
    return true;
  } catch (e) {
    if (
      e &&
      typeof e === 'object' &&
      'statusCode' in e &&
      [404, 410].includes(Number(e.statusCode))
    ) {
      await Subscription.deleteOne({ _id: device._id, sessionId: device.sessionId });
      return false;
    }
    throw e;
  }
}
