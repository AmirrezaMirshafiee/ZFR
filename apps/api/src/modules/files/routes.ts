import { Schema, model } from 'mongoose';
import { AccessGrant, Version } from '../training/models.js';
import { Router, type RequestHandler } from 'express';
import multer from 'multer';
import { normalizeUpload } from './normalize.js';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { PrivateFile, User, Audit } from '../../core/models.js';
import { AppError } from '../../core/errors.js';
import { csrf, principal, limitIp } from '../../core/security.js';
export const DownloadLog = model(
  'DownloadLog',
  new Schema({
    actorId: { type: Schema.Types.ObjectId, required: true, index: true },
    fileId: { type: Schema.Types.ObjectId, required: true },
    versionId: Schema.Types.ObjectId,
    kind: { type: String, enum: ['signed', 'content'], required: true },
    at: { type: Date, default: Date.now },
  }),
);
export interface FileStorage {
  backupRead?(key: string): Promise<Buffer>;
  read?(key: string): Promise<Buffer>;
  put(key: string, body: Buffer, mime: string): Promise<void>;
  remove(key: string): Promise<void>;
  signedUrl(key: string, mime: string): Promise<string>;
}
const objectId = z.string().regex(/^[0-9a-f]{24}$/i);
const uploadSchema = z.strictObject({
  kind: z.enum(['receipt', 'avatar', 'media']),
  ownerStudentId: objectId.optional(),
});
export function receiveImageUpload(fields = 2): RequestHandler {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      // Multer stops when the boundary is reached. The normalizer enforces the inclusive limit.
      fileSize: 5 * 1024 * 1024 + 1,
      files: 1,
      fields,
      fieldSize: 100,
      fieldNameSize: 48,
      parts: fields + 2,
      headerPairs: 32,
    },
  });
  const receive = upload.single('file');
  return (req, res, next) => {
    if (!req.is('multipart/form-data'))
      throw new AppError(415, 'INVALID_UPLOAD', 'قالب ارسال فایل معتبر نیست.');
    if (Number(req.get('content-length')) > 5 * 1024 * 1024 + 16384)
      throw new AppError(422, 'VALIDATION', 'فایل باید حداکثر ۵ مگابایت باشد.');
    receive(req, res, (error) =>
      next(
        error && !(error instanceof multer.MulterError)
          ? new AppError(422, 'INVALID_UPLOAD', 'فایل یا فرم بارگذاری ناقص است.')
          : error,
      ),
    );
  };
}
export function fileRouter(storage: FileStorage) {
  const router = Router();

  router.post(
    '/',
    csrf,
    limitIp('upload', 20, 60000),
    (req, res, next) => {
      const user = principal(req).user;
      if (user.role === 'assistant' && !user.permissions.includes('files:write'))
        throw new AppError(403, 'FORBIDDEN', 'اجازه بارگذاری ندارید.');
      next();
    },
    receiveImageUpload(),
    async (req, res) => {
      const body = uploadSchema.parse(req.body),
        user = principal(req).user;
      if (user.role === 'assistant' && body.kind === 'receipt')
        throw new AppError(403, 'FORBIDDEN', 'دسترسی به رسید مجاز نیست.');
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
      const { data, mime, ext } = await normalizeUpload(req.file.buffer, body.kind);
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
          .catch(() =>
            req.log.warn({ event: 'file.cleanup-failed' }, 'Orphan file cleanup needed'),
          );
        throw error;
      }
    },
  );
  router.get(['/:id/url', '/:id/content'], limitIp('download', 60, 60000), async (req, res) => {
    const parsed = objectId.safeParse(req.params.id);
    if (!parsed.success) throw new AppError(404, 'NOT_FOUND', 'فایل پیدا نشد.');
    const user = principal(req).user;
    if (user.role === 'assistant' && !user.permissions.includes('files:read'))
      throw new AppError(403, 'FORBIDDEN', 'اجازه دریافت فایل ندارید.');
    const file = await PrivateFile.findById(parsed.data);
    // Progress photos require a fresh sharing check on every read, including S3.
    if (!file || file.kind === 'progress') throw new AppError(404, 'NOT_FOUND', 'فایل پیدا نشد.');
    if (user.role === 'assistant' && file.kind === 'receipt')
      throw new AppError(403, 'FORBIDDEN', 'دسترسی به رسید مجاز نیست.');
    if (user.role === 'student') {
      let allowed = false;
      if (['avatar', 'receipt'].includes(file.kind))
        allowed = String(file.ownerStudentId) === user.id;
      else {
        const grants = await AccessGrant.find({ studentId: user.id });
        allowed = Boolean(
          await Version.exists({
            _id: { $in: grants.map((g) => g.versionId) },
            studentId: user.id,
            ...(file.kind === 'pdf'
              ? { pdfFileId: file._id }
              : {
                  $or: [
                    { 'snapshot.days.items.mediaIds': String(file._id) },
                    { 'snapshot.days.blocks.items.mediaIds': String(file._id) },
                  ],
                }),
          }),
        );
      }
      if (!allowed) throw new AppError(404, 'NOT_FOUND', 'فایل پیدا نشد.');
    }
    const logPdf = async (kind: 'signed' | 'content') => {
      if (file.kind !== 'pdf') return;
      const version = await Version.findOne({ pdfFileId: file._id }).select('_id').lean();
      await DownloadLog.create({
        actorId: user.id,
        fileId: file._id,
        versionId: version?._id,
        kind,
      });
    };
    if (req.path.endsWith('/content')) {
      if (!storage.read) throw new AppError(404, 'NOT_FOUND', 'فایل پیدا نشد.');
      const body = await storage.read(file.key);
      await logPdf('content');
      await Audit.create({ actorId: user.id, action: 'file.download', target: String(file._id) });
      res
        .set('Content-Type', file.mime)
        .set(
          'Content-Disposition',
          `attachment; filename="${file._id}.${file.mime === 'application/pdf' ? 'pdf' : 'webp'}"`,
        )
        .send(body);
      return;
    }
    const url = storage.read
      ? `/api/v1/files/${file._id}/content`
      : await storage.signedUrl(file.key, file.mime);
    await Audit.create({ actorId: user.id, action: 'file.download', target: String(file._id) });
    if (!storage.read) await logPdf('signed');
    res.json({ url, expiresIn: 300 });
  });
  return router;
}
