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
export async function dispatchNext(sms: SmsAdapter, now = new Date()) {
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: TIME_ZONE,
      hour: 'numeric',
      hourCycle: 'h23',
    }).format(now),
  );
  if (hour < 9 || hour >= 21) return false;
  // A crash during the third attempt must not trigger a fourth provider call.
  await Outbox.updateMany(
    { status: 'processing', lockedUntil: { $lt: now }, attempts: { $gte: 3 } },
    { $set: { status: 'failed', lastError: 'DELIVERY_UNCONFIRMED' }, $unset: { lockedUntil: 1 } },
  );
  const job = await Outbox.findOneAndUpdate(
    {
      runAt: { $lte: now },
      attempts: { $lt: 3 },
      $or: [{ status: 'pending' }, { status: 'processing', lockedUntil: { $lt: now } }],
    },
    {
      $set: { status: 'processing', lockedUntil: new Date(now.valueOf() + 60000) },
      $inc: { attempts: 1 },
    },
    { returnDocument: 'after', sort: { runAt: 1 } },
  );
  if (!job) return false;
  try {
    if (job.event !== 'sms.notification') throw new Error('UNSUPPORTED_EVENT');
    const payload = smsPayload.parse(job.payload);
    await sms.send({ ...payload, idempotencyKey: job.dedupeKey });
    await Outbox.updateOne(
      { _id: job._id, attempts: job.attempts, status: 'processing' },
      { $set: { status: 'sent' }, $unset: { lockedUntil: 1, lastError: 1 } },
    );
  } catch {
    await Outbox.updateOne(
      { _id: job._id, attempts: job.attempts, status: 'processing' },
      {
        $set: {
          status: job.attempts >= 3 ? 'failed' : 'pending',
          runAt: new Date(now.valueOf() + 60000 * 2 ** (job.attempts - 1)),
          lastError: 'DELIVERY_FAILED',
        },
        $unset: { lockedUntil: 1 },
      },
    );
  }
  return true;
}
