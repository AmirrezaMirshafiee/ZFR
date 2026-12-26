import { Router } from 'express';
import multer from 'multer';
import { fileTypeFromBuffer } from 'file-type';
import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { PrivateFile, User, Audit } from '../../core/models.js';
import { AppError } from '../../core/errors.js';
import { csrf, principal, limitIp } from '../../core/security.js';
export interface FileStorage {
  put(key: string, body: Buffer, mime: string): Promise<void>;
  remove(key: string): Promise<void>;
  signedUrl(key: string, mime: string): Promise<string>;
}
const objectId = z.string().regex(/^[0-9a-f]{24}$/i);
const uploadSchema = z.object({
  kind: z.enum(['receipt', 'avatar', 'media']),
  ownerStudentId: objectId.optional(),
});
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 2, fieldSize: 100, parts: 3 },
});
export function fileRouter(storage: FileStorage) {
  const router = Router();
  router.post('/', csrf, limitIp('upload', 20, 60000), upload.single('file'), async (req, res) => {
    const body = uploadSchema.parse(req.body),
      user = principal(req).user;
    if (user.role === 'assistant' && !user.permissions.includes('files:write'))
      throw new AppError(403, 'FORBIDDEN', 'اجازه بارگذاری ندارید.');
    if (
      user.role === 'student' &&
      (body.kind === 'media' || (body.ownerStudentId && body.ownerStudentId !== user.id))
    )
      throw new AppError(403, 'FORBIDDEN', 'اجازه بارگذاری ندارید.');
    const ownerStudentId = user.role === 'student' ? user.id : body.ownerStudentId;
    if (body.kind !== 'media' && !ownerStudentId)
      throw new AppError(422, 'VALIDATION', 'مالک فایل مشخص نیست.');
    if (
      ownerStudentId &&
      !(await User.exists({ _id: ownerStudentId, role: 'student', archivedAt: null }))
    )
      throw new AppError(404, 'NOT_FOUND', 'شاگرد پیدا نشد.');
    if (!req.file) throw new AppError(422, 'VALIDATION', 'فایل را انتخاب کنید.');
    let detected;
    try {
      detected = await fileTypeFromBuffer(req.file.buffer);
    } catch {
      throw new AppError(422, 'VALIDATION', 'فایل ناقص یا خراب است.');
    }
    if (
      !detected ||
      !['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(detected.mime)
    )
      throw new AppError(422, 'VALIDATION', 'فقط JPG، PNG، WebP و PDF مجاز است.');
    if (detected.mime === 'application/pdf' && body.kind !== 'receipt')
      throw new AppError(422, 'VALIDATION', 'برای این بخش تصویر انتخاب کنید.');
    let data = req.file.buffer,
      mime = detected.mime,
      ext = detected.ext;
    if (mime.startsWith('image/')) {
      try {
        data = await sharp(data, { limitInputPixels: 25000000 })
          .rotate()
          .resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 85 })
          .toBuffer();
      } catch {
        throw new AppError(422, 'VALIDATION', 'تصویر خراب یا بیش از حد بزرگ است.');
      }
      mime = 'image/webp';
      ext = 'webp';
    }
    const key = `${body.kind}/${randomUUID()}.${ext}`;
    await storage.put(key, data, mime);
    try {
      const file = await PrivateFile.create({
        key,
        kind: body.kind,
        mime,
        size: data.length,
        ownerStudentId,
        uploadedBy: user.id,
      });
      res.status(201).json({ id: String(file._id), mime, size: data.length });
    } catch (error) {
      await storage
        .remove(key)
        .catch(() => req.log.warn({ event: 'file.cleanup-failed' }, 'Orphan file cleanup needed'));
      throw error;
    }
  });
  router.get('/:id/url', limitIp('download', 60, 60000), async (req, res) => {
    const parsed = objectId.safeParse(req.params.id);
    if (!parsed.success) throw new AppError(404, 'NOT_FOUND', 'فایل پیدا نشد.');
    const user = principal(req).user;
    if (user.role === 'assistant' && !user.permissions.includes('files:read'))
      throw new AppError(403, 'FORBIDDEN', 'اجازه دریافت فایل ندارید.');
    // Published program PDFs will use accessGrants in phase 4; ownership alone never opens them.
    const file = await PrivateFile.findOne({
      _id: parsed.data,
      ...(user.role === 'student'
        ? { ownerStudentId: user.id, kind: { $in: ['receipt', 'avatar'] } }
        : {}),
    });
    if (!file) throw new AppError(404, 'NOT_FOUND', 'فایل پیدا نشد.');
    const url = await storage.signedUrl(file.key, file.mime);
    await Audit.create({ actorId: user.id, action: 'file.download', target: String(file._id) });
    res.json({ url, expiresIn: 300 });
  });
  return router;
}
