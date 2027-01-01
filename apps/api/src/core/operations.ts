import mongoose, { Schema, model } from 'mongoose';
import { tehranDate, type Operations } from '@zfr/shared';
import { Notification } from '../modules/training/models.js';
import { Delivery } from '../modules/notifications/delivery.js';
import { Outbox, User } from './models.js';
import { latestBackup } from './backup.js';
import type { Config } from './config.js';
import type { LocalStatus } from './jobs/local.js';
import { localEvents } from './jobs/outbox.js';

export const SmsDaily = model(
  'SmsDaily',
  new Schema({
    date: { type: String, unique: true, required: true },
    accepted: { type: Number, default: 0 },
    failed: { type: Number, default: 0 },
  }),
);
export async function recordOtp(accepted: boolean) {
  await SmsDaily.updateOne(
    { date: tehranDate() },
    { $inc: { [accepted ? 'accepted' : 'failed']: 1 } },
    { upsert: true },
  ).catch(() => console.warn('OTP metrics unavailable'));
}
type BackgroundJob = 'backup' | 'reminders' | 'dispatch' | 'reports' | 'resume';
export async function reportFailure(kind: BackgroundJob | 'api') {
  const message = {
    backup: 'پشتیبان‌گیری شبانه انجام نشد. فضای ذخیره‌سازی و تنظیمات را بررسی کنید.',
    reminders: 'اجرای یادآوری عضویت ناموفق بود.',
    resume: 'بررسی خودکار پایان فریز انجام نشد. وضعیت سرویس‌ها را بررسی کنید.',
    dispatch: 'پردازش صف ارسال با خطا روبه‌رو شد.',
    reports: 'دریافت گزارش تحویل از لیمو انجام نشد. پیامک‌ها دوباره ارسال نمی‌شوند.',
    api: 'خطای داخلی در سرویس ثبت شد. گزارش خطاها را بررسی کنید.',
  }[kind];
  const recipients = await User.find({ role: 'coach', status: 'active', archivedAt: null })
    .select('_id')
    .lean();
  for (const user of recipients)
    await Notification.updateOne(
      { dedupeKey: 'system:' + kind + ':' + user._id + ':' + tehranDate() },
      { $setOnInsert: { message, userId: user._id, type: 'system.failed' } },
      { upsert: true },
    );
}
export async function monitored(name: BackgroundJob, run: () => Promise<unknown>) {
  try {
    await run();
  } catch {
    console.error('Background job failed', name);
    await reportFailure(name).catch(() => console.error('Panel failure alert unavailable'));
    throw Error('JOB_FAILED_' + name);
  }
}
export async function operations(config: Config, local?: LocalStatus): Promise<Operations> {
  const date = tehranDate(),
    since = new Date(date + 'T00:00:00+03:30');
  const pending = { status: { $in: ['pending', 'processing'] as const } };
  const [jobs, queued, failed, backup, accepted, missed, otp, deferred] = await Promise.all([
    local
      ? []
      : mongoose.connection
          .db!.collection('agendaJobs')
          .find({ name: { $in: ['outbox.dispatch', 'billing.resume'] } })
          .project({ name: 1, lastFinishedAt: 1, failedAt: 1, lastRunAt: 1, nextRunAt: 1 })
          .toArray(),
    Outbox.countDocuments(local ? { ...pending, event: { $in: localEvents } } : pending),
    Outbox.countDocuments({ status: 'failed', updatedAt: { $gte: since } }),
    latestBackup(config).catch(() => null),
    Delivery.countDocuments({ channel: 'sms', status: 'sent', updatedAt: { $gte: since } }),
    Delivery.countDocuments({ channel: 'sms', status: 'failed', updatedAt: { $gte: since } }),
    SmsDaily.findOne({ date }).lean(),
    local ? Outbox.countDocuments({ ...pending, event: { $nin: localEvents } }) : 0,
  ]);
  const lastSuccess = (name: string) => {
    const job = jobs.find((j) => j.name === name);
    if (!job?.lastFinishedAt || (job.failedAt && job.failedAt >= job.lastRunAt)) return null;
    return new Date(job.lastFinishedAt);
  };
  const last = local ? local.dispatch : lastSuccess('outbox.dispatch');
  const resume = local ? local.resume : lastSuccess('billing.resume');
  const recent = (when: Date | null) => !!when && Date.now() - when.valueOf() < 120000;
  return {
    localOnly: !!local,
    workerActive: !local?.dispatchFailed && recent(last),
    freezeActive: !local?.resumeFailed && recent(resume),
    lastFreezeCheck: resume?.toISOString() ?? null,
    deferred,
    queued,
    failed,
    backupEnabled: !!config.BACKUP_DIR,
    lastBackup: backup ? new Date(Number(backup.split('-')[1])).toISOString() : null,
    smsAccepted: accepted + (otp?.accepted ?? 0),
    smsFailed: missed + (otp?.failed ?? 0),
    lastDispatch: last ? new Date(last).toISOString() : null,
  };
}
