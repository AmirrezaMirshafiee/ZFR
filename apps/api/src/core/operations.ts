import mongoose, { Schema, model } from 'mongoose';
import { tehranDate, type Operations } from '@zfr/shared';
import { Notification } from '../modules/training/models.js';
import { Delivery } from '../modules/notifications/delivery.js';
import { Outbox, User } from './models.js';
import { latestBackup } from './backup.js';
import type { Config } from './config.js';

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
export async function reportFailure(kind: 'backup' | 'reminders' | 'dispatch' | 'reports' | 'api') {
  const message = {
    backup: 'پشتیبان‌گیری شبانه انجام نشد. فضای ذخیره‌سازی و تنظیمات را بررسی کنید.',
    reminders: 'اجرای یادآوری عضویت ناموفق بود.',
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
export async function monitored(
  name: 'backup' | 'reminders' | 'dispatch' | 'reports',
  run: () => Promise<unknown>,
) {
  try {
    await run();
  } catch {
    console.error('Background job failed', name);
    await reportFailure(name).catch(() => console.error('Panel failure alert unavailable'));
    throw Error('JOB_FAILED_' + name);
  }
}
export async function operations(config: Config): Promise<Operations> {
  const date = tehranDate(),
    since = new Date(date + 'T00:00:00+03:30');
  const [jobs, queued, failed, backup, accepted, missed, otp] = await Promise.all([
    mongoose.connection
      .db!.collection('agendaJobs')
      .find({ name: { $in: ['outbox.dispatch', 'billing.reminders', 'backup.nightly'] } })
      .project({ name: 1, lastFinishedAt: 1, failedAt: 1, lastRunAt: 1, nextRunAt: 1 })
      .toArray(),
    Outbox.countDocuments({ status: { $in: ['pending', 'processing'] } }),
    Outbox.countDocuments({ status: 'failed', updatedAt: { $gte: since } }),
    latestBackup(config).catch(() => null),
    Delivery.countDocuments({ channel: 'sms', status: 'sent', updatedAt: { $gte: since } }),
    Delivery.countDocuments({ channel: 'sms', status: 'failed', updatedAt: { $gte: since } }),
    SmsDaily.findOne({ date }).lean(),
  ]);
  const queue = jobs.find((j) => j.name === 'outbox.dispatch');
  const last = queue?.lastFinishedAt;
  return {
    workerActive: !!last && Date.now() - new Date(last).getTime() < 120000,
    queued,
    failed,
    backupEnabled: !!config.BACKUP_DIR,
    lastBackup: backup ? new Date(Number(backup.split('-')[1])).toISOString() : null,
    smsAccepted: accepted + (otp?.accepted ?? 0),
    smsFailed: missed + (otp?.failed ?? 0),
    lastDispatch: last ? new Date(last).toISOString() : null,
  };
}
