import mongoose, { Schema, model, type ClientSession } from 'mongoose';
import { normalizeUpload } from '../files/normalize.js';
import { Router } from 'express';
import { studioDefaults, studioSchema, smsSenderSchema, type StudioSettings } from '@zfr/shared';
import { AppError } from '../../core/errors.js';
import { csrf, requireRole, limitIp, principal } from '../../core/security.js';
import { Audit } from '../../core/models.js';
import type { Config } from '../../core/config.js';
import { smsInfo } from '../notifications/sms.js';

export const Studio = model(
  'StudioSettings',
  new Schema(
    {
      key: { type: String, unique: true, required: true },
      revision: { type: Number, required: true },
      settings: Schema.Types.Mixed,
    },
    { timestamps: true, minimize: false },
  ),
);
export async function getStudio(session: ClientSession | null = null): Promise<StudioSettings> {
  const doc = await Studio.findOne({ key: 'studio' }).session(session).lean();
  return doc ? studioSchema.parse({ ...doc.settings, revision: doc.revision }) : studioDefaults;
}
export async function configuredSmsSender() {
  const studio = await Studio.findOne({ key: 'studio' }).select('settings.smsSender').lean();
  return smsSenderSchema.parse(studio?.settings?.smsSender ?? '');
}
export async function notificationMessages(
  session: ClientSession,
): Promise<StudioSettings['messages']> {
  const doc = await Studio.findOne({ key: 'studio' })
    .select('settings.messages')
    .session(session)
    .lean();
  return studioSchema.shape.messages.parse(doc?.settings?.messages ?? {});
}
export async function pdfStyle(session: ClientSession) {
  const { logo, pdfTheme, pdfFooter } = await getStudio(session);
  return { logo, pdfTheme, pdfFooter };
}
async function normalizeLogo(value: string) {
  const input = Buffer.from(value.split(',')[1]!, 'base64');
  const { data } = await normalizeUpload(input, 'logo');
  return 'data:image/webp;base64,' + data.toString('base64');
}
export function studioRouter(config: Config) {
  const r = Router();
  r.get('/studio', requireRole('coach'), async (_req, res) => {
    res.json(await getStudio());
  });
  r.put('/studio', requireRole('coach'), csrf, limitIp('studio', 15, 60000), async (req, res) => {
    const { revision, ...settings } = studioSchema.parse(req.body);
    await mongoose.connection.transaction(async (session) => {
      const current = await getStudio(session);
      if (revision !== current.revision)
        throw new AppError(409, 'CONFLICT', 'تنظیمات تغییر کرده است. صفحه را تازه کنید.');
      // Preserve the saved sender if an older client submits only the template fields.
      settings.smsSender ??= current.smsSender ?? '';
      if (settings.logo && settings.logo !== current.logo)
        settings.logo = await normalizeLogo(settings.logo);
      await Studio.updateOne(
        { key: 'studio', revision },
        { $set: { settings }, $inc: { revision: 1 } },
        { upsert: revision === 0, session },
      );
      await Audit.create(
        [{ actorId: principal(req).user.id, action: 'settings.updated', target: 'studio' }],
        { session },
      );
    });
    res.json({ ...settings, revision: revision + 1 });
  });
  r.get('/sms', requireRole('coach'), limitIp('sms-info', 6, 60000), async (_req, res) => {
    try {
      const sender = (await configuredSmsSender()) || config.SMS_SENDER;
      res.json(await smsInfo({ ...config, SMS_SENDER: sender }));
    } catch {
      throw new AppError(
        502,
        'SMS_INFO_FAILED',
        'استعلام لیمو انجام نشد. کلید و اتصال سرویس را بررسی کنید.',
      );
    }
  });
  return r;
}
