import type { ClientSession } from 'mongoose';
import { z } from 'zod';
import { mobileSchema, TIME_ZONE } from '@zfr/shared';
import { Outbox } from '../models.js';
import type { SmsAdapter } from '../../modules/notifications/sms.js';
export async function enqueue(
  event: string,
  payload: unknown,
  dedupeKey: string,
  session: ClientSession,
) {
  await Outbox.updateOne(
    { dedupeKey },
    { $setOnInsert: { event, payload, status: 'pending', attempts: 0, runAt: new Date() } },
    { upsert: true, session },
  );
}
const smsPayload = z.object({
  mobile: mobileSchema,
  template: z.string().min(1),
  parameters: z.record(z.string(), z.string()),
});
export type JobHandlers = {
  handle(event: string, payload: unknown): Promise<void>;
  failed(event: string, payload: unknown, dedupeKey?: string): Promise<void>;
};
export async function dispatchNext(sms: SmsAdapter, now = new Date(), handlers?: JobHandlers) {
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: TIME_ZONE,
      hour: 'numeric',
      hourCycle: 'h23',
    }).format(now),
  );
  const smsHours = hour >= 9 && hour < 21;
  const eligible = smsHours
    ? handlers
      ? {}
      : { event: 'sms.notification' }
    : { event: { $ne: 'sms.notification' } };
  if (!smsHours && !handlers) return false;
  // Limo has no documented idempotency key. Do not retry an uncertain SMS delivery.
  if (sms.retrySafe === false)
    await Outbox.updateMany(
      { event: 'sms.notification', status: 'processing', lockedUntil: { $lt: now } },
      { $set: { status: 'failed', lastError: 'DELIVERY_UNCONFIRMED' }, $unset: { lockedUntil: 1 } },
    );
  // A crash during the third attempt must not trigger a fourth provider call.
  const abandoned = await Outbox.find({
    status: 'processing',
    lockedUntil: { $lt: now },
    attempts: { $gte: 3 },
  });
  for (const job of abandoned) await handlers?.failed(job.event, job.payload, job.dedupeKey);
  await Outbox.updateMany(
    { status: 'processing', lockedUntil: { $lt: now }, attempts: { $gte: 3 } },
    { $set: { status: 'failed', lastError: 'DELIVERY_UNCONFIRMED' }, $unset: { lockedUntil: 1 } },
  );
  const job = await Outbox.findOneAndUpdate(
    {
      ...eligible,
      runAt: { $lte: now },
      attempts: { $lt: 3 },
      $or: [{ status: 'pending' }, { status: 'processing', lockedUntil: { $lt: now } }],
    },
    {
      $set: { status: 'processing', lockedUntil: new Date(now.valueOf() + 120000) },
      $inc: { attempts: 1 },
    },
    { returnDocument: 'after', sort: { runAt: 1 } },
  );
  if (!job) return false;
  try {
    if (job.event === 'sms.notification') {
      const payload = smsPayload.parse(job.payload);
      await sms.send({ ...payload, idempotencyKey: job.dedupeKey });
    } else if (handlers) await handlers.handle(job.event, job.payload);
    else throw new Error('UNSUPPORTED_EVENT');
    await Outbox.updateOne(
      { _id: job._id, attempts: job.attempts, status: 'processing' },
      { $set: { status: 'sent' }, $unset: { lockedUntil: 1, lastError: 1 } },
    );
  } catch (error) {
    const final =
      job.attempts >= 3 ||
      (job.event === 'sms.notification' &&
        sms.retrySafe === false &&
        !(error instanceof Error && error.message === 'SMS_DELIVERY_FAILED'));
    if (final) await handlers?.failed(job.event, job.payload, job.dedupeKey);
    await Outbox.updateOne(
      { _id: job._id, attempts: job.attempts, status: 'processing' },
      {
        $set: {
          status: final ? 'failed' : 'pending',
          runAt: new Date(now.valueOf() + 60000 * 2 ** (job.attempts - 1)),
          lastError:
            error instanceof Error && error.message === 'SMS_TEMPLATE_REQUIRED'
              ? 'SMS_TEMPLATE_REQUIRED'
              : 'DELIVERY_FAILED',
        },
        $unset: { lockedUntil: 1 },
      },
    );
  }
  return true;
}
