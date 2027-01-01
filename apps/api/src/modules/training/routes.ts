import { pdfStyle } from '../settings/studio.js';
import { dashboard } from './dashboard.js';
import { currentFreeze } from '../billing/freeze.js';
import { lockStudent } from '../billing/service.js';
import { listQuery, byName, order, search, pageResult, literalSearch } from '../../core/list.js';
import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import {
  exerciseSchema,
  stageKeys,
  trainingItems,
  cloneTrainingDays,
  canPublishDays,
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
// Keep the original coach-entered spelling and try a common catalog spelling as well.
// Both alternatives go through the same escaped, literal search.
function exerciseTerm(value: string) {
  const input = normalizeSearch(value);
  const alternate = input
    .replace(/(زیر|بالا) (بغل|سینه)/g, '$1$2')
    .replace(/سر شانه/g, 'سرشانه')
    .replace(/(جلو|پشت)(پا|بازو)/g, '$1 $2')
    .replace(/سیمکش/g, 'سیم کش')
    .replaceAll('-', ' ');
  const original = literalSearch(input);
  return input === alternate
    ? original
    : new RegExp(original.source + '|' + literalSearch(alternate).source, 'i');
}
const exerciseQuery = listQuery.extend({
  sort: byName,
  muscle: listQuery.shape.q,
  equipment: listQuery.shape.q,
  purpose: z.enum(stageKeys).optional(),
  difficulty: z.enum(['beginner', 'intermediate', 'advanced']).optional(),
});
const programQuery = listQuery.extend({
  sort: byName,
  studentId: objectIdSchema.optional(),
  state: z.enum(['draft', 'ready', 'published']).optional(),
});
const versionQuery = listQuery.extend({
  sort: byName,
  status: z.enum(['published', 'superseded']).optional(),
  pdf: z.enum(['ready', 'failed', 'queued']).optional(),
});
const versionFilter = (q: z.infer<typeof versionQuery>) => ({
  ...search(q.q, 'snapshot.title', 'snapshot.goal', 'studentName', 'coachName'),
  ...(q.status ? { status: q.status } : {}),
  ...(q.pdf ? { pdfStatus: q.pdf } : {}),
});
const view = (doc: { toObject: () => Record<string, unknown> }) => {
  const { _id, __v: _, ...data } = doc.toObject();
  void _;
  delete data.pdfStyle;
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
  const items = body.days.flatMap(trainingItems);
  const exerciseIds = [...new Set(items.flatMap((i) => (i.exerciseId ? [i.exerciseId] : [])))];
  if (
    (await ExerciseModel.countDocuments({ _id: { $in: exerciseIds }, archivedAt: null }).session(
      session ?? null,
    )) !== exerciseIds.length
  )
    throw new AppError(422, 'VALIDATION', 'حرکت حذف‌شده یا نامعتبر است.');
  await media([...new Set(items.flatMap((i) => i.mediaIds))], session);
}
function freshDays(days: ProgramInput['days']) {
  return cloneTrainingDays(days, randomUUID);
}
export function trainingRouter() {
  const r = Router();
  r.use(['/exercises', '/programs', '/templates', '/calendar', '/versions'], requireRole('coach'));
  r.get('/exercises', async (req, res) => {
    const q = exerciseQuery.parse(req.query);
    const term = exerciseTerm(q.q);
    const filter = {
      archivedAt: null,
      ...(q.q ? { $or: [{ searchName: term }, { equipment: term }, { primaryMuscle: term }] } : {}),
      ...(q.muscle ? { primaryMuscle: exerciseTerm(q.muscle) } : {}),
      ...(q.equipment ? { equipment: exerciseTerm(q.equipment) } : {}),
      ...(q.purpose ? { purpose: q.purpose === 'main' ? { $in: ['main', null] } : q.purpose } : {}),
      ...(q.difficulty ? { difficulty: q.difficulty } : {}),
    };
    const [items, total] = await Promise.all([
      ExerciseModel.find(filter)
        .sort(order(q.sort, 'searchName'))
        .skip((q.page - 1) * 30)
        .limit(30),
      ExerciseModel.countDocuments(filter),
    ]);
    res.json({ items: items.map(view), total, pages: Math.ceil(total / 30), page: q.page });
  });
  r.post('/exercises', csrf, async (req, res) => {
    const b = exerciseSchema.parse(req.body);
    await media(b.mediaIds);
    res.status(201).json(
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
    const q = programQuery.parse(req.query),
      filter = {
        ...(q.studentId ? { studentId: q.studentId } : {}),
        ...search(q.q, 'title', 'goal'),
        ...(q.state ? { state: q.state } : {}),
      };
    const [items, total] = await Promise.all([
      Assignment.find(filter)
        .sort(order(q.sort, 'title', 'updatedAt'))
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
    const { revision: rev, ...raw } = revision.loose().parse(req.body);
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
        const student =
          action === 'publish'
            ? await lockStudent(String(a.studentId), session)
            : await activeStudent(String(a.studentId), session);
        const body = programSchema.parse({
          studentId: String(a.studentId),
          title: a.title,
          goal: a.goal,
          startDate: a.startDate,
          endDate: a.endDate,
          days: a.days,
        });
        await validateDays(body, session);
        if (!canPublishDays(body.days))
          throw new AppError(422, 'VALIDATION', 'حداقل یک حرکت لازم است.');
        if (action === 'ready') {
          a.state = 'ready';
          a.revision++;
          await a.save({ session });
          output = view(a);
          return;
        }
        const number = (await Version.countDocuments({ assignmentId: a._id }).session(session)) + 1;
        // Save coaching instructions with the version. Later edits must not change its guide.
        const sources = await ExerciseModel.find({
          _id: {
            $in: body.days
              .flatMap(trainingItems)
              .map((item) => item.exerciseId)
              .filter(Boolean),
          },
        })
          .select('instructions mistakes videoUrl equipment primaryMuscle')
          .session(session)
          .lean();
        const guides = Object.fromEntries(sources.map(({ _id, ...guide }) => [String(_id), guide]));
        const [v] = await Version.create(
          [
            {
              assignmentId: a._id,
              studentId: a.studentId,
              number,
              snapshot: body,
              guides,
              pdfStyle: await pdfStyle(session),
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
        if (period && !(await currentFreeze(String(a.studentId), today, session)))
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
  r.get('/programs/:id/versions', async (req, res) => {
    const q = versionQuery.parse(req.query);
    const filter = { assignmentId: id(req.params.id), ...versionFilter(q) };
    const [versions, total] = await Promise.all([
      Version.find(filter)
        .sort(order(q.sort, 'snapshot.title', 'number'))
        .skip((q.page - 1) * 30)
        .limit(30),
      Version.countDocuments(filter),
    ]);
    res.json(pageResult(versions.map(view), total, q.page));
  });
  r.post('/programs/:id/copy', csrf, async (req, res) => {
    const b = z.object({ studentId: objectIdSchema }).strict().parse(req.body),
      a = await Assignment.findById(id(req.params.id));
    if (!a) throw new AppError(404, 'NOT_FOUND', 'برنامه پیدا نشد.');
    await activeStudent(b.studentId);
    res.status(201).json(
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
  r.get('/templates', async (req, res) => {
    const q = listQuery.extend({ sort: byName }).parse(req.query);
    const filter = search(q.q, 'title');
    const [items, total] = await Promise.all([
      Template.find(filter)
        .sort(order(q.sort, 'title', 'updatedAt'))
        .skip((q.page - 1) * 30)
        .limit(30),
      Template.countDocuments(filter),
    ]);
    res.json(pageResult(items.map(view), total, q.page));
  });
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
    const b = listQuery
      .omit({ page: true })
      .extend({
        from: dateOnlySchema,
        to: dateOnlySchema,
        kind: z.enum(['rest', 'training']).optional(),
      })
      .parse(req.query);
    if (b.to < b.from || (Date.parse(b.to) - Date.parse(b.from)) / 86400000 > 93)
      throw new AppError(422, 'VALIDATION', 'بازه تقویم حداکثر ۹۳ روز است.');
    const items = await Assignment.aggregate([
      { $match: { startDate: { $lte: b.to }, endDate: { $gte: b.from } } },
      { $unwind: '$days' },
      {
        $match: {
          'days.date': { $gte: b.from, $lte: b.to },
          ...search(b.q, 'title', 'days.title'),
          ...(b.kind ? { 'days.isRest': b.kind === 'rest' } : {}),
        },
      },
      { $sort: { 'days.date': b.sort === 'oldest' ? 1 : -1, _id: 1, 'days.id': 1 } },
      { $limit: 501 },
      {
        $project: {
          _id: 0,
          programId: { $toString: '$_id' },
          studentId: { $toString: '$studentId' },
          title: 1,
          dayTitle: '$days.title',
          date: '$days.date',
          isRest: '$days.isRest',
          state: 1,
        },
      },
    ]);
    res.json({ items: items.slice(0, 500), truncated: items.length > 500 });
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
  r.get('/dashboard', async (req, res) => {
    const { user, sessionId } = principal(req);
    res.json(await dashboard(user.id, sessionId));
  });
  r.get('/programs', async (req, res) => {
    const grants = await AccessGrant.find({ studentId: principal(req).user.id });
    const q = versionQuery.parse(req.query);
    const filter = {
      _id: { $in: grants.map((g) => g.versionId) },
      studentId: principal(req).user.id,
      ...versionFilter(q),
    };
    const [versions, total] = await Promise.all([
      Version.find(filter)
        .select(
          'number snapshot.title snapshot.startDate snapshot.endDate status pdfStatus publishedAt',
        )
        .sort(order(q.sort, 'snapshot.title', 'publishedAt'))
        .skip((q.page - 1) * 30)
        .limit(30),
      Version.countDocuments(filter),
    ]);
    res.json(pageResult(versions.map(view), total, q.page));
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
  r.get('/', async (req, res) => {
    const q = listQuery
      .extend({
        read: z.enum(['yes', 'no']).optional(),
        kind: z.enum(['failed', 'program', 'billing']).optional(),
      })
      .parse(req.query);
    const filter = {
      userId: principal(req).user.id,
      ...search(q.q, 'message'),
      ...(q.read ? { readAt: q.read === 'yes' ? { $ne: null } : null } : {}),
      ...(q.kind
        ? {
            type:
              q.kind === 'failed'
                ? { $in: ['pdf.failed', 'sms.failed', 'sms.test', 'system.failed'] }
                : q.kind === 'billing'
                  ? {
                      $in: [
                        'payment.submitted',
                        'payment.settlement',
                        'payment.approved',
                        'payment.free',
                        'payment.exception',
                        'payment.rejected',
                        'payment.partial',
                        'membership.reminder',
                        'membership.freeze',
                        'membership.frozen',
                        'membership.resumed',
                        'membership.freezeRejected',
                      ],
                    }
                  : { $in: ['program.published', 'workout.completed'] },
          }
        : {}),
    };
    const [items, total] = await Promise.all([
      Notification.find(filter)
        .select('type message createdAt readAt versionId studentId')
        .sort(order(q.sort, 'message'))
        .skip((q.page - 1) * 30)
        .limit(30),
      Notification.countDocuments(filter),
    ]);
    res.json(pageResult(items.map(view), total, q.page));
  });
  return r;
}
