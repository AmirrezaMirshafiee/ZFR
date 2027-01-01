import { Preference, sendPush, type PushSender } from '../../modules/notifications/push.js';
import { Delivery, stillEligible } from '../../modules/notifications/delivery.js';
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
  userId: z.string().optional(),
  periodId: z.string().optional(),
  reminderDate: z.string().optional(),
  periodEnd: z.string().optional(),
  parameters: z.record(z.string(), z.string()),
});
export type JobHandlers = {
  handle(event: string, payload: unknown): Promise<void>;
  failed(event: string, payload: unknown, dedupeKey?: string): Promise<void>;
};
// Local previews may only process explicitly supported internal events. Never
// claim a delivery, including stale locks and future channels we don't know yet.
export const localEvents = ['pdf.generate', 'training.published', 'progress.remove'];
export function dispatchLocal(handlers: JobHandlers, now = new Date()) {
  return dispatch(null, now, handlers);
}
export async function dispatchNext(
  sms: SmsAdapter,
  now = new Date(),
  handlers?: JobHandlers,
  push?: PushSender,
) {
  return dispatch(sms, now, handlers, push);
}
async function dispatch(
  sms: SmsAdapter | null,
  now: Date,
  handlers?: JobHandlers,
  push?: PushSender,
) {
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: TIME_ZONE,
      hour: 'numeric',
      hourCycle: 'h23',
    }).format(now),
  );
  const hours = hour >= 9 && hour < 21;
  const channels = ['sms.notification', 'push.notification'];
  const internal = { event: { $in: localEvents } };
  const eligible = !sms
    ? internal
    : hours
      ? handlers
        ? {}
        : { event: { $in: push ? channels : ['sms.notification'] } }
      : { event: { $nin: channels } };
  if (!hours && !handlers) return false;
  // Limo has no documented idempotency key. Do not retry an uncertain SMS delivery.
  const abandoned = await Outbox.find({
    ...(!sms ? internal : {}),
    status: 'processing',
    lockedUntil: { $lt: now },
    $or: [
      { attempts: { $gte: 3 } },
      ...(sms?.retrySafe === false ? [{ event: 'sms.notification' }] : []),
    ],
  });
  for (const job of abandoned) {
    await handlers?.failed(job.event, job.payload, job.dedupeKey);
    if (channels.includes(job.event))
      await Delivery.updateOne(
        { dedupeKey: job.dedupeKey },
        { $set: { status: 'failed', error: 'DELIVERY_UNCONFIRMED', attempts: job.attempts } },
      );
    await Outbox.updateOne(
      { _id: job._id, status: 'processing', lockedUntil: { $lt: now } },
      { $set: { status: 'failed', lastError: 'DELIVERY_UNCONFIRMED' }, $unset: { lockedUntil: 1 } },
    );
  }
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
  const delivery = async (status: string, error?: string) => {
    if (channels.includes(job.event))
      await Delivery.updateOne(
        { dedupeKey: job.dedupeKey },
        { $set: { status, attempts: job.attempts, error: error ?? null } },
      );
  };
  const cancel = async () => {
    await delivery('cancelled');
    await Outbox.updateOne(
      { _id: job._id, attempts: job.attempts, status: 'processing' },
      { $set: { status: 'cancelled' }, $unset: { lockedUntil: 1 } },
    );
    return true;
  };
  try {
    if (job.event === 'push.notification') {
      if (!push) throw new Error('PUSH_DISABLED');
      await delivery('processing');
      if (!(await sendPush(job.payload, now, push))) return cancel();
      await delivery('sent');
    } else if (job.event === 'sms.notification') {
      if (!sms) throw new Error('SMS_DISABLED');
      const payload = smsPayload.parse(job.payload);
      if (
        !(await stillEligible(payload, now)) ||
        (payload.userId && (await Preference.exists({ userId: payload.userId, sms: false })))
      )
        return cancel();
      await delivery('processing');
      const { mobile, template, parameters } = payload;
      const receipt = await sms.send({
        mobile,
        template,
        parameters,
        idempotencyKey: job.dedupeKey,
      });
      if (receipt?.providerId && sms.blockedIds) {
        await Delivery.updateOne(
          { dedupeKey: job.dedupeKey },
          {
            $set: {
              status: 'sent',
              attempts: job.attempts,
              error: null,
              providerId: receipt.providerId,
              statusChecks: 0,
              nextStatusAt: new Date(now.valueOf() + 60000),
            },
          },
        );
      } else await delivery('sent');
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
        sms?.retrySafe === false &&
        !(error instanceof Error && error.message === 'SMS_DELIVERY_FAILED'));
    await delivery(
      final ? 'failed' : 'pending',
      error instanceof Error && error.message === 'SMS_TEMPLATE_REQUIRED'
        ? 'SMS_TEMPLATE_REQUIRED'
        : 'DELIVERY_FAILED',
    );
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
