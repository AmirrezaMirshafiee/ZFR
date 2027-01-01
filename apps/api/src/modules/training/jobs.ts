import mongoose from 'mongoose';
import { z } from 'zod';
import { objectIdSchema } from '@zfr/shared';
import { Version, Notification, AccessGrant } from './models.js';
import { User } from '../../core/models.js';
import { notify } from '../notifications/notify.js';
import { generateVersionPdf } from './pdf.js';
import type { FileStorage } from '../files/routes.js';
export function trainingJobs(storage: FileStorage) {
  return {
    async handle(event: string, payload: unknown) {
      if (event === 'progress.remove') {
        const { key } = z
          .strictObject({ key: z.string().regex(/^progress\/[a-f0-9-]{36}\.webp$/) })
          .parse(payload);
        await storage.remove(key);
        return;
      }
      const { versionId } = z.object({ versionId: objectIdSchema }).parse(payload);
      if (event === 'pdf.generate') {
        await generateVersionPdf(versionId, storage);
        return;
      }
      if (event !== 'training.published') throw new Error('UNSUPPORTED_EVENT');
      const v = await Version.findById(versionId);
      if (!v) throw new Error('VERSION_NOT_FOUND');
      await mongoose.connection.transaction(async (session) => {
        const granted = await AccessGrant.exists({
          studentId: v.studentId,
          versionId: v._id,
        }).session(session);
        // Only announce a program that the student can actually open.
        if (!granted) return;
        const student = await User.findOne({
          _id: v.studentId,
          status: 'active',
          archivedAt: null,
        }).session(session);
        await notify(
          session,
          v.studentId,
          'program.published',
          `نسخه ${v.number} برنامه تمرینی شما منتشر شد.`,
          `published:${versionId}`,
          student
            ? { mobile: student.mobile, template: 'program-published', name: student.name }
            : undefined,
          v._id,
        );
      });
    },
    async failed(event: string, payload: unknown, dedupeKey?: string) {
      if (event === 'sms.notification' && dedupeKey) {
        const coaches = await User.find({ role: 'coach', status: 'active' });
        for (const coach of coaches)
          await Notification.updateOne(
            { dedupeKey: `sms-failed:${dedupeKey}:${coach._id}` },
            {
              $setOnInsert: {
                userId: coach._id,
                type: 'sms.failed',
                message:
                  'ارسال یک پیامک اعلان انجام نشد یا نتیجه آن نامشخص است. تنظیمات خط یا الگوی لیمو و گزارش ارسال سرویس را بررسی کنید.',
              },
            },
            { upsert: true },
          );
        return;
      }
      if (event !== 'pdf.generate') return;
      const { versionId } = z.object({ versionId: objectIdSchema }).parse(payload);
      await mongoose.connection.transaction(async (session) => {
        const v = await Version.findOneAndUpdate(
          { _id: versionId, pdfStatus: { $ne: 'ready' } },
          { $set: { pdfStatus: 'failed' } },
          { session },
        );
        if (!v) return;
        const coaches = await User.find({ role: 'coach', status: 'active' }).session(session);
        for (const c of coaches)
          await Notification.updateOne(
            { dedupeKey: `pdf-failed:${versionId}:${c._id}` },
            {
              $setOnInsert: {
                userId: c._id,
                type: 'pdf.failed',
                message: `ساخت PDF برنامه ${v.snapshot.title} ناموفق بود. از تاریخچه برنامه دوباره تلاش کنید.`,
                versionId: v._id,
              },
            },
            { session, upsert: true },
          );
      });
    },
  };
}
