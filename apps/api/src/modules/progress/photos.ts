import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import type { Router } from 'express';
import {
  objectIdSchema,
  photoSchema,
  removeProgressSchema,
  sharePhotoSchema,
  type ProgressPhoto,
} from '@zfr/shared';
import { AppError } from '../../core/errors.js';
import { PrivateFile, Audit } from '../../core/models.js';
import { principal, csrf, limitIp } from '../../core/security.js';
import { enqueue } from '../../core/jobs/outbox.js';
import { receiveImageUpload, type FileStorage } from '../files/routes.js';
import { normalizeUpload } from '../files/normalize.js';
import { owner, checkStudent, conflict, notFound, audit } from './access.js';

type File = InstanceType<typeof PrivateFile>;
export function photoView(file: File): ProgressPhoto {
  return {
    id: String(file._id),
    date: file.progressDate!,
    angle: file.angle!,
    shared: !!file.shared,
    revision: file.revision!,
  };
}
export function photoRoutes(r: Router, role: 'coach' | 'student', storage: FileStorage) {
  r.get('/photos/:id', limitIp('progress-read', 90, 60000), async (req, res) => {
    const file = await PrivateFile.findOne({
      _id: objectIdSchema.parse(req.params.id),
      kind: 'progress',
      ownerStudentId: owner(req),
      ...(role === 'coach' ? { shared: true } : {}),
    });
    if (!file) throw notFound();
    const read = storage.read ?? storage.backupRead;
    if (!read) throw new AppError(503, 'STORAGE_UNAVAILABLE', 'نمایش تصویر در دسترس نیست.');
    const data = await read.call(storage, file.key);
    await Audit.create({
      actorId: principal(req).user.id,
      action: 'progress.photo.view',
      target: String(file._id),
    });
    res
      .set({
        'Cache-Control': 'private, no-store',
        'Content-Disposition': 'inline',
        'Content-Type': 'image/webp',
        'X-Content-Type-Options': 'nosniff',
        'Cross-Origin-Resource-Policy': 'same-origin',
      })
      .send(data);
  });
  if (role !== 'student') return;
  r.post(
    '/photos',
    csrf,
    limitIp('progress-upload', 12, 60000),
    receiveImageUpload(3),
    async (req, res) => {
      const studentId = owner(req),
        data = photoSchema.parse(req.body);
      if (!req.file) throw new AppError(422, 'VALIDATION', 'یک تصویر انتخاب کنید.');
      const scope = {
        kind: 'progress' as const,
        ownerStudentId: studentId,
        progressDate: data.date,
        angle: data.angle,
      };
      if (await PrivateFile.exists(scope))
        throw new AppError(409, 'DUPLICATE_ANGLE', 'برای این تاریخ و زاویه قبلاً عکس ثبت شده است.');
      const normalized = await normalizeUpload(req.file.buffer, 'progress');
      const key = 'progress/' + randomUUID() + '.webp';
      await storage.put(key, normalized.data, normalized.mime);
      try {
        const file = await mongoose.connection.transaction(async (session) => {
          await checkStudent(studentId, session);
          const created = await new PrivateFile({
            ...scope,
            key,
            uploadedBy: studentId,
            shared: data.shared,
            revision: 0,
            mime: normalized.mime,
            size: normalized.data.length,
          }).save({ session });
          await audit(studentId, 'photo.created', String(created._id), session);
          return created;
        });
        res.status(201).json(photoView(file));
      } catch (e) {
        await storage
          .remove(key)
          .catch(() =>
            req.log.warn({ event: 'progress.cleanup-failed' }, 'Photo cleanup required'),
          );
        throw e;
      }
    },
  );
  r.put('/photos/:id', csrf, async (req, res) => {
    const studentId = owner(req),
      id = objectIdSchema.parse(req.params.id),
      { shared, revision } = sharePhotoSchema.parse(req.body);
    const result = await mongoose.connection.transaction(async (session) => {
      await checkStudent(studentId, session);
      const file = await PrivateFile.findOneAndUpdate(
        { _id: id, ownerStudentId: studentId, kind: 'progress', revision },
        { $set: { shared }, $inc: { revision: 1 } },
        { session, returnDocument: 'after' },
      );
      if (!file) throw conflict();
      await audit(studentId, shared ? 'photo.shared' : 'photo.unshared', id, session);
      return file;
    });
    res.json(photoView(result));
  });
  r.delete('/photos/:id', csrf, async (req, res) => {
    const studentId = owner(req),
      id = objectIdSchema.parse(req.params.id),
      { revision } = removeProgressSchema.parse(req.body);
    await mongoose.connection.transaction(async (session) => {
      await checkStudent(studentId, session);
      const file = await PrivateFile.findOneAndDelete(
        { _id: id, ownerStudentId: studentId, kind: 'progress', revision },
        { session },
      );
      if (!file) throw conflict();
      // Revoke access at commit. The outbox retries physical deletion on storage outages.
      await enqueue('progress.remove', { key: file.key }, 'progress:remove:' + id, session);
      await audit(studentId, 'photo.deleted', id, session);
    });
    res.status(204).end();
  });
}
