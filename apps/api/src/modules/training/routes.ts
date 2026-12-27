import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import {
  exerciseSchema,
  programSchema,
  templateSchema,
  normalizeSearch,
  objectIdSchema,
  dateOnlySchema,
  tehranDate,
  type ProgramInput,
} from '@zfr/shared';
import {
  Assignment,
  ExerciseModel,
  Version,
  Template,
  AccessGrant,
  BillingPeriod,
  Notification,
} from './models.js';
import { User, PrivateFile, Audit } from '../../core/models.js';
import { requireRole, csrf, principal } from '../../core/security.js';
import { AppError } from '../../core/errors.js';
import { enqueue } from '../../core/jobs/outbox.js';
const id = (value: unknown) => {
  const p = objectIdSchema.safeParse(value);
  if (!p.success) throw new AppError(404, 'NOT_FOUND', 'پیدا نشد.');
  return p.data;
};
const revision = z.object({ revision: z.number().int().min(0) }).strict();
const pageSchema = z
  .object({
    page: z.coerce.number().int().min(1).max(1000).default(1),
    q: z.string().max(80).default(''),
    muscle: z.string().max(80).default(''),
    studentId: objectIdSchema.optional(),
  })
  .strict();
const view = (doc: { toObject: () => Record<string, unknown> }) => {
  const { _id, __v: _, ...data } = doc.toObject();
  void _;
  return { ...data, id: String(_id) };
};
async function activeStudent(studentId: string, session?: mongoose.ClientSession) {
  const user = await User.findOne({
    _id: studentId,
    role: 'student',
    status: { $ne: 'archived' },
  }).session(session ?? null);
  if (!user) throw new AppError(404, 'NOT_FOUND', 'شاگرد پیدا نشد.');
  return user;
}
async function media(ids: string[], session?: mongoose.ClientSession) {
  if (
    (await PrivateFile.countDocuments({ _id: { $in: ids }, kind: 'media' }).session(
      session ?? null,
    )) !== new Set(ids).size
  )
    throw new AppError(422, 'VALIDATION', 'رسانه حرکت معتبر نیست.');
}
async function validateDays(body: ProgramInput, session?: mongoose.ClientSession) {
  for (const day of body.days)
    for (const item of day.items) {
      if (
        item.exerciseId &&
        !(await ExerciseModel.exists({ _id: item.exerciseId, archivedAt: null }).session(
          session ?? null,
        ))
      )
        throw new AppError(422, 'VALIDATION', 'حرکت حذف‌شده یا نامعتبر است.');
      await media(item.mediaIds, session);
    }
}
function freshDays(days: ProgramInput['days']) {
  return days.map((d) => ({
    ...d,
    id: randomUUID(),
    items: d.items.map((i) => ({ ...i, id: randomUUID() })),
  }));
}
export function trainingRouter() {
  const r = Router();
  r.use(['/exercises', '/programs', '/templates', '/calendar', '/versions'], requireRole('coach'));
  r.get('/exercises', async (req, res) => {
    const q = pageSchema.parse(req.query);
    const filter = {
      archivedAt: null,
      ...(q.q
        ? { searchName: { $regex: normalizeSearch(q.q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') } }
        : {}),
      ...(q.muscle ? { primaryMuscle: q.muscle } : {}),
    };
    const [items, total] = await Promise.all([
      ExerciseModel.find(filter)
        .sort({ _id: -1 })
        .skip((q.page - 1) * 30)
        .limit(30),
      ExerciseModel.countDocuments(filter),
    ]);
    res.json({ items: items.map(view), total, pages: Math.ceil(total / 30), page: q.page });
  });
  r.post('/exercises', csrf, async (req, res) => {
    const b = exerciseSchema.parse(req.body);
    await media(b.mediaIds);
    res
      .status(201)
      .json(
        view(
          await ExerciseModel.create({
            ...b,
            searchName: normalizeSearch(`${b.nameFa} ${b.nameEn}`),
          }),
        ),
      );
  });
  r.patch('/exercises/:id', csrf, async (req, res) => {
    const b = exerciseSchema.extend({ revision: z.number().int().min(0) }).parse(req.body);
    await media(b.mediaIds);
    const doc = await ExerciseModel.findOneAndUpdate(
      { _id: id(req.params.id), revision: b.revision, archivedAt: null },
      {
        $set: {
          ...b,
          revision: b.revision + 1,
          searchName: normalizeSearch(`${b.nameFa} ${b.nameEn}`),
        },
      },
      { returnDocument: 'after' },
    );
    if (!doc) throw new AppError(409, 'CONFLICT', 'حرکت تغییر کرده است.');
    res.json(view(doc));
  });
  r.post('/exercises/:id/archive', csrf, async (req, res) => {
    const b = revision.parse(req.body);
    const doc = await ExerciseModel.findOneAndUpdate(
      { _id: id(req.params.id), revision: b.revision },
      { $set: { archivedAt: new Date() }, $inc: { revision: 1 } },
      { returnDocument: 'after' },
    );
    if (!doc) throw new AppError(409, 'CONFLICT', 'حرکت تغییر کرده است.');
    res.json(view(doc));
  });
  r.get('/programs', async (req, res) => {
    const q = pageSchema.parse(req.query),
      filter = q.studentId ? { studentId: q.studentId } : {};
    const [items, total] = await Promise.all([
      Assignment.find(filter)
        .sort({ updatedAt: -1, _id: -1 })
        .skip((q.page - 1) * 30)
        .limit(30),
      Assignment.countDocuments(filter),
    ]);
    res.json({ items: items.map(view), total, pages: Math.ceil(total / 30), page: q.page });
  });
  r.post('/programs', csrf, async (req, res) => {
    const b = programSchema.parse(req.body);
    await activeStudent(b.studentId);
    await validateDays(b);
    res.status(201).json(view(await Assignment.create(b)));
  });
  r.get('/programs/:id', async (req, res) => {
    const doc = await Assignment.findById(id(req.params.id));
    if (!doc) throw new AppError(404, 'NOT_FOUND', 'برنامه پیدا نشد.');
    res.json(view(doc));
  });
  r.patch('/programs/:id', csrf, async (req, res) => {
    const rev = revision.parse({ revision: req.body.revision }).revision;
    const { revision: _, ...raw } = req.body;
    void _;
    const b = programSchema.parse(raw);
    await activeStudent(b.studentId);
    await validateDays(b);
    const doc = await Assignment.findOneAndUpdate(
      { _id: id(req.params.id), studentId: b.studentId, revision: rev },
      { $set: { ...b, state: 'draft' }, $inc: { revision: 1 } },
      { returnDocument: 'after' },
    );
    if (!doc) throw new AppError(409, 'CONFLICT', 'برنامه تغییر کرده است؛ صفحه را تازه‌سازی کنید.');
    res.json(view(doc));
  });
  for (const action of ['ready', 'publish'] as const)
    r.post(`/programs/:id/${action}`, csrf, async (req, res) => {
      const key = id(req.params.id),
        rev = revision.parse(req.body).revision;
      let output: unknown;
      await mongoose.connection.transaction(async (session) => {
        const a = await Assignment.findOne({ _id: key, revision: rev }).session(session);
        if (!a) throw new AppError(409, 'CONFLICT', 'نسخه پیش‌نویس تغییر کرده است.');
        if (action === 'publish' && a.state !== 'ready')
          throw new AppError(409, 'NOT_READY', 'ابتدا برنامه را آماده انتشار کنید.');
        const student = await activeStudent(String(a.studentId), session);
        const body = programSchema.parse({
          studentId: String(a.studentId),
          title: a.title,
          goal: a.goal,
          startDate: a.startDate,
          endDate: a.endDate,
          days: a.days,
        });
        await validateDays(body, session);
        if (!body.days.some((d) => !d.isRest && d.items.length))
          throw new AppError(422, 'VALIDATION', 'حداقل یک حرکت لازم است.');
        if (action === 'ready') {
          a.state = 'ready';
          a.revision++;
          await a.save({ session });
          output = view(a);
          return;
        }
        const number = (await Version.countDocuments({ assignmentId: a._id }).session(session)) + 1;
        const [v] = await Version.create(
          [
            {
              assignmentId: a._id,
              studentId: a.studentId,
              number,
              snapshot: body,
              studentName: student.name,
              coachName: principal(req).user.name,
            },
          ],
          { session },
        );
        await Version.updateMany(
          { assignmentId: a._id, _id: { $ne: v!._id } },
          { $set: { status: 'superseded' } },
          { session },
        );
        a.currentVersionId = v!._id;
        a.state = 'published';
        a.revision++;
        await a.save({ session });
        const today = tehranDate(),
          period = await BillingPeriod.findOne({
            studentId: a.studentId,
            status: 'active',
            startDate: { $lte: today },
            endDate: { $gte: today },
          }).session(session);
        if (period)
          await AccessGrant.create(
            [{ studentId: a.studentId, versionId: v!._id, billingPeriodId: period._id }],
            { session },
          );
        await enqueue('pdf.generate', { versionId: String(v!._id) }, `pdf:${v!._id}`, session);
        await enqueue(
          'training.published',
          { versionId: String(v!._id), userId: String(student._id) },
          `published:${v!._id}`,
          session,
        );
        await Audit.create(
          [
            {
              actorId: principal(req).user.id,
              action: 'program.published',
              target: String(v!._id),
            },
          ],
          { session },
        );
        output = { program: view(a), version: view(v!) };
      });
      res.json(output);
    });
  r.get('/programs/:id/versions', async (req, res) =>
    res.json({
      items: (
        await Version.find({ assignmentId: id(req.params.id) })
          .sort({ number: -1 })
          .limit(100)
      ).map(view),
    }),
  );
  r.post('/programs/:id/copy', csrf, async (req, res) => {
    const b = z.object({ studentId: objectIdSchema }).strict().parse(req.body),
      a = await Assignment.findById(id(req.params.id));
    if (!a) throw new AppError(404, 'NOT_FOUND', 'برنامه پیدا نشد.');
    await activeStudent(b.studentId);
    res
      .status(201)
      .json(
        view(
          await Assignment.create({
            studentId: b.studentId,
            title: `کپی ${a.title}`.slice(0, 150),
            goal: a.goal,
            startDate: a.startDate,
            endDate: a.endDate,
            days: freshDays(a.days),
          }),
        ),
      );
  });
  r.get('/templates', async (_req, res) =>
    res.json({ items: (await Template.find().sort({ updatedAt: -1 }).limit(100)).map(view) }),
  );
  r.post('/templates', csrf, async (req, res) =>
    res.status(201).json(view(await Template.create(templateSchema.parse(req.body)))),
  );
  r.post('/templates/:id/apply', csrf, async (req, res) => {
    const b = z
        .object({ studentId: objectIdSchema, startDate: dateOnlySchema, endDate: dateOnlySchema })
        .strict()
        .parse(req.body),
      t = await Template.findById(id(req.params.id));
    if (!t) throw new AppError(404, 'NOT_FOUND', 'الگو پیدا نشد.');
    await activeStudent(b.studentId);
    const body = programSchema.parse({
      ...b,
      title: t.title,
      days: freshDays(t.days).map((d) => ({ ...d, date: null })),
    });
    await validateDays(body);
    res.status(201).json(view(await Assignment.create(body)));
  });
  r.get('/calendar', async (req, res) => {
    const b = z.object({ from: dateOnlySchema, to: dateOnlySchema }).strict().parse(req.query);
    if (b.to < b.from || (Date.parse(b.to) - Date.parse(b.from)) / 86400000 > 93)
      throw new AppError(422, 'VALIDATION', 'بازه تقویم حداکثر ۹۳ روز است.');
    const programs = await Assignment.find({
      startDate: { $lte: b.to },
      endDate: { $gte: b.from },
    }).limit(500);
    res.json({
      items: programs.flatMap((p) =>
        (p.days as ProgramInput['days'])
          .filter((d) => d.date && d.date >= b.from && d.date <= b.to)
          .map((d) => ({
            programId: String(p._id),
            studentId: String(p.studentId),
            title: p.title,
            dayTitle: d.title,
            date: d.date,
            isRest: d.isRest,
            state: p.state,
          })),
      ),
      truncated: programs.length === 500,
    });
  });
  r.post('/versions/:id/pdf/retry', csrf, async (req, res) => {
    const v = await Version.findOne({ _id: id(req.params.id), pdfStatus: 'failed' });
    if (!v) throw new AppError(409, 'CONFLICT', 'PDF نیاز به بازسازی ندارد.');
    await mongoose.connection.transaction(async (session) => {
      const updated = await Version.updateOne(
        { _id: v._id, pdfStatus: 'failed' },
        { $set: { pdfStatus: 'queued' } },
        { session },
      );
      if (!updated.modifiedCount)
        throw new AppError(409, 'CONFLICT', 'PDF قبلاً در صف قرار گرفته است.');
      await enqueue(
        'pdf.generate',
        { versionId: String(v._id) },
        `pdf:${v._id}:retry:${randomUUID()}`,
        session,
      );
    });
    res.status(202).json({ status: 'queued' });
  });
  return r;
}
export function studentTrainingRouter() {
  const r = Router();
  r.use(requireRole('student'));
  r.get('/programs', async (req, res) => {
    const grants = await AccessGrant.find({ studentId: principal(req).user.id });
    const versions = await Version.find({
      _id: { $in: grants.map((g) => g.versionId) },
      studentId: principal(req).user.id,
    })
      .sort({ publishedAt: -1 })
      .limit(100);
    res.json({ items: versions.map(view) });
  });
  r.get('/versions/:id', async (req, res) => {
    const versionId = id(req.params.id),
      studentId = principal(req).user.id;
    if (!(await AccessGrant.exists({ studentId, versionId })))
      throw new AppError(404, 'NOT_FOUND', 'برنامه در دسترس نیست.');
    const v = await Version.findOne({ _id: versionId, studentId });
    if (!v) throw new AppError(404, 'NOT_FOUND', 'برنامه پیدا نشد.');
    res.json(view(v));
  });
  return r;
}
export function notificationRouter() {
  const r = Router();
  r.get('/', async (req, res) =>
    res.json({
      items: (
        await Notification.find({ userId: principal(req).user.id })
          .sort({ _id: -1 })
          .limit(100)
      ).map(view),
    }),
  );
  return r;
}
