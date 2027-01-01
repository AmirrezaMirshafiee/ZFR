import mongoose from 'mongoose';
import { Router, type Request } from 'express';
import { audit, owner, conflict, checkStudent, notFound } from './access.js';
import {
  objectIdSchema,
  tehranDate,
  measurementSchema,
  editMeasurementSchema,
  reviewMeasurementSchema,
  removeProgressSchema,
  performanceSummary,
  type Measurement,
  type Workout,
} from '@zfr/shared';
import { PrivateFile } from '../../core/models.js';
import { AppError } from '../../core/errors.js';
import { principal, requireRole, csrf, limitIp } from '../../core/security.js';
import { WorkoutLog } from '../training/workout-model.js';
import { BodyMeasurement } from './models.js';
import { photoRoutes, photoView } from './photos.js';
import type { FileStorage } from '../files/routes.js';

type Row = InstanceType<typeof BodyMeasurement>;
function view(row: Row, actor: string): Measurement {
  return {
    id: String(row._id),
    date: row.date,
    author: row.author as Measurement['author'],
    editable: String(row.authorId) === actor,
    values: row.values,
    note: row.note,
    feedback: row.feedback,
    revision: row.revision,
  };
}
export function progressRouter(storage: FileStorage) {
  const router = Router();
  for (const role of ['student', 'coach'] as const) {
    const r = Router({ mergeParams: true });
    router.use(
      role === 'student' ? '/me/progress' : '/students/:studentId/progress',
      requireRole(role),
      r,
    );
    r.get('/', async (req, res) => {
      const studentId = owner(req);
      await checkStudent(studentId);
      const [rows, photos] = await Promise.all([
        BodyMeasurement.find({ studentId }).sort({ date: -1 }),
        PrivateFile.find({
          kind: 'progress',
          ownerStudentId: studentId,
          ...(role === 'coach' ? { shared: true } : {}),
        })
          .sort({ progressDate: -1, angle: 1 })
          .select('_id progressDate angle shared revision'),
      ]);
      res.json({
        items: rows.map((row) => view(row, principal(req).user.id)),
        photos: photos.map(photoView),
      });
    });
    r.get('/records', async (req, res) => {
      const studentId = owner(req);
      await checkStudent(studentId);
      const perf = performanceSummary();
      const cursor = WorkoutLog.find({ studentId, open: false, finishedAt: { $ne: null } })
        .sort({ finishedAt: 1, _id: 1 })
        .select('movements progress.sets finishedAt')
        .lean()
        .cursor();
      for await (const log of cursor)
        perf.add(tehranDate(log.finishedAt!), {
          movements: log.movements,
          progress: log.progress as Workout['progress'],
        });
      res.json(perf.result());
    });
    r.post('/', csrf, limitIp('progress-write', 45, 60000), async (req, res) => {
      const studentId = owner(req),
        actorId = principal(req).user.id,
        data = measurementSchema.parse(req.body);
      const row = await mongoose.connection.transaction(async (session) => {
        await checkStudent(studentId, session);
        if (await BodyMeasurement.exists({ studentId, date: data.date }).session(session))
          throw new AppError(
            409,
            'DUPLICATE_DATE',
            'برای این تاریخ اندازه‌گیری ثبت شده است. همان ردیف را ویرایش کنید.',
          );
        const record = await new BodyMeasurement({
          ...data,
          studentId,
          author: role,
          authorId: actorId,
        }).save({ session });
        await audit(actorId, 'created', String(record._id), session);
        return record;
      });
      res.status(201).json(view(row, actorId));
    });
    const write = async (req: Request, action: 'edit' | 'delete' | 'review') => {
      const studentId = owner(req),
        actorId = principal(req).user.id,
        id = objectIdSchema.parse(req.params.id);
      const data =
        action === 'edit'
          ? { action, ...editMeasurementSchema.parse(req.body) }
          : action === 'review'
            ? { action, ...reviewMeasurementSchema.parse(req.body) }
            : { action, ...removeProgressSchema.parse(req.body) };
      return mongoose.connection.transaction(async (session) => {
        await checkStudent(studentId, session);
        const row = await BodyMeasurement.findOne({ _id: id, studentId }).session(session);
        if (!row) throw notFound();
        if (action !== 'review' && String(row.authorId) !== actorId)
          throw new AppError(403, 'OWNER_ONLY', 'فقط ثبت‌کننده می‌تواند اندازه‌ها را تغییر دهد.');
        if (data.revision !== row.revision) throw conflict();
        if (action === 'delete') await row.deleteOne({ session });
        else {
          if (data.action === 'edit') {
            if (
              data.date !== row.date &&
              (await BodyMeasurement.exists({ studentId, date: data.date }).session(session))
            )
              throw new AppError(409, 'DUPLICATE_DATE', 'برای این تاریخ اندازه‌گیری ثبت شده است.');
            row.values = data.values;
            row.date = data.date;
            row.note = data.note;
            // A review refers to the exact measurements the coach saw.
            row.feedback = '';
          }
          if (data.action === 'review') row.feedback = data.feedback;
          row.revision++;
          await row.save({ session });
        }
        await audit(actorId, action, id, session);
        return view(row, actorId);
      });
    };
    r.put('/:id', csrf, async (req, res) => {
      res.json(await write(req, 'edit'));
    });
    r.delete('/:id', csrf, async (req, res) => {
      await write(req, 'delete');
      res.status(204).end();
    });
    if (role === 'coach')
      r.put('/:id/feedback', csrf, async (req, res) => {
        res.json(await write(req, 'review'));
      });
    photoRoutes(r, role, storage);
  }
  return router;
}
