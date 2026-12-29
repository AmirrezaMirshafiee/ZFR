import mongoose, { Schema, model, type ClientSession } from 'mongoose';
import sharp from 'sharp';
import { Router } from 'express';
import { studioDefaults, studioSchema, type StudioSettings } from '@zfr/shared';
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
  try {
    const input = Buffer.from(value.split(',')[1]!, 'base64');
    const image = sharp(input, { limitInputPixels: 4000000 });
    const metadata = await image.metadata();
    if (!['png', 'jpeg', 'webp'].includes(metadata.format) || (metadata.pages ?? 1) > 1)
      throw new Error();
    const bytes = await image
      .rotate()
      .resize(320, 200, { fit: 'inside', withoutEnlargement: true })
      .webp()
      .toBuffer();
    return 'data:image/webp;base64,' + bytes.toString('base64');
  } catch {
    throw new AppError(
      422,
      'VALIDATION',
      'لوگو باید تصویر معتبر با حداکثر چهار میلیون پیکسل باشد.',
    );
  }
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
      res.json(await smsInfo(config));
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
