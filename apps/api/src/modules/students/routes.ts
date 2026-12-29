import { getStudio } from '../settings/studio.js';
import { listQuery, order, search } from '../../core/list.js';
import { Router } from 'express';
import mongoose, { type ClientSession } from 'mongoose';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import {
  createStudentSchema,
  updateStudentSchema,
  updateSelfProfileSchema,
  studentListSchema,
  noteSchema,
  normalizeSearch,
  normalizeMobile,
  objectIdSchema,
  type Student,
} from '@zfr/shared';
import { User, Session, Otp, Audit, PrivateFile } from '../../core/models.js';
import { csrf, requireRole, principal, hashPassword, limitIp } from '../../core/security.js';
import { AppError } from '../../core/errors.js';
import { StudentProfile, CoachNote } from './models.js';

function studentId(value: unknown): string {
  const parsed = objectIdSchema.safeParse(value);
  if (!parsed.success) throw new AppError(404, 'NOT_FOUND', 'شاگرد پیدا نشد.');
  return parsed.data;
}
async function loadStudent(id: string, session?: ClientSession) {
  const user = await User.findOne({ _id: id, role: 'student' }).session(session ?? null);
  const profile = await StudentProfile.findOne({ userId: id }).session(session ?? null);
  if (!user || !profile) throw new AppError(404, 'NOT_FOUND', 'پروفایل شاگرد پیدا نشد.');
  return { user, profile };
}
function serialize({ user, profile }: Awaited<ReturnType<typeof loadStudent>>): Student {
  return {
    id: String(user._id),
    name: profile.name,
    mobile: user.mobile,
    status: user.status as Student['status'],
    type: profile.type as Student['type'],
    level: profile.level as Student['level'],
    goal: profile.goal,
    limitations: profile.limitations,
    birthDate: profile.birthDate ?? null,
    heightCm: profile.heightCm ?? null,
    weightKg: profile.weightKg ?? null,
    avatarFileId: profile.avatarFileId ? String(profile.avatarFileId) : null,
    feeOverride: profile.feeOverride ?? null,
    defaultDuration: profile.defaultDuration,
    revision: profile.revision,
    archivedAt: profile.archivedAt?.toISOString() ?? null,
    createdAt: profile.createdAt.toISOString(),
  };
}
async function revoke(userId: mongoose.Types.ObjectId, session: ClientSession) {
  await Session.deleteMany({ userId }, { session });
  await Otp.deleteMany({ userId }, { session });
}
async function updateProfile(
  id: string,
  body: z.infer<typeof updateStudentSchema>,
  actorId: string,
) {
  await mongoose.connection.transaction(async (session) => {
    const { user, profile } = await loadStudent(id, session);
    if (user.status === 'archived')
      throw new AppError(409, 'ARCHIVED', 'پروفایل آرشیوشده قابل ویرایش نیست.');
    if (profile.revision !== body.revision)
      throw new AppError(409, 'STALE_PROFILE', 'پروفایل تغییر کرده است. صفحه را تازه‌سازی کنید.');
    if (
      body.avatarFileId &&
      !(await PrivateFile.exists({
        _id: body.avatarFileId,
        ownerStudentId: id,
        kind: 'avatar',
      }).session(session))
    )
      throw new AppError(404, 'NOT_FOUND', 'تصویر متعلق به این شاگرد نیست.');
    const { mobile, ...changes } = body;
    if (mobile && mobile !== user.mobile) {
      await revoke(user._id, session);
      user.authVersion += 1;
      user.mobile = mobile;
    }
    if (changes.name) {
      user.name = changes.name;
      profile.searchName = normalizeSearch(changes.name);
    }
    profile.set(changes);
    profile.revision = body.revision + 1;
    await user.save({ session });
    await profile.save({ session });
    await Audit.create([{ actorId, action: 'student.updated', target: id }], { session });
  });
  return serialize(await loadStudent(id));
}
const regex = (value: string) => new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
export function studentsRouter() {
  const router = Router();
  router.use(requireRole('coach'));
  router.get('/', async (req, res) => {
    const query = studentListSchema.parse(req.query);
    const match: Record<string, unknown> = { 'account.role': 'student' };
    if (query.type !== 'all') match.type = query.type;
    match['account.status'] = query.status === 'all' ? { $ne: 'archived' } : query.status;
    if (query.q) {
      const mobile = normalizeMobile(query.q);
      match.$or = [
        { searchName: regex(normalizeSearch(query.q)) },
        ...(/^\d+$/.test(mobile) ? [{ 'account.mobile': regex(mobile) }] : []),
      ];
    }
    const [result] = await StudentProfile.aggregate([
      {
        $lookup: {
          from: User.collection.name,
          localField: 'userId',
          foreignField: '_id',
          pipeline: [{ $project: { mobile: 1, status: 1, role: 1 } }],
          as: 'account',
        },
      },
      { $unwind: '$account' },
      { $match: match },
      { $sort: order(query.sort, 'searchName') },
      {
        $facet: {
          items: [
            { $skip: (query.page - 1) * query.limit },
            { $limit: query.limit },
            {
              $project: {
                _id: 0,
                id: { $toString: '$userId' },
                name: 1,
                mobile: '$account.mobile',
                status: '$account.status',
                type: 1,
                level: 1,
                goal: 1,
                limitations: 1,
                birthDate: 1,
                heightCm: 1,
                weightKg: 1,
                avatarFileId: { $toString: '$avatarFileId' },
                feeOverride: 1,
                defaultDuration: 1,
                revision: 1,
                archivedAt: 1,
                createdAt: 1,
              },
            },
          ],
          count: [{ $count: 'total' }],
        },
      },
    ]);
    const total = result?.count[0]?.total ?? 0;
    res.json({
      items: result?.items ?? [],
      total,
      page: query.page,
      limit: query.limit,
      pages: Math.ceil(total / query.limit),
    });
  });
  router.post('/', csrf, limitIp('student-create', 30, 60000), async (req, res) => {
    const body = createStudentSchema.parse(req.body),
      temporaryPassword = randomBytes(12).toString('base64url');
    if (req.body.defaultDuration === undefined)
      body.defaultDuration = (await getStudio()).defaultDuration;
    const passwordHash = await hashPassword(temporaryPassword);
    let id = '';
    await mongoose.connection.transaction(async (session) => {
      const [user] = await User.create(
        [
          {
            name: body.name,
            mobile: body.mobile,
            passwordHash,
            role: 'student',
            mustChangePassword: true,
          },
        ],
        { session },
      );
      id = String(user!._id);
      await StudentProfile.create(
        [{ ...body, userId: id, searchName: normalizeSearch(body.name) }],
        { session },
      );
      await Audit.create(
        [{ actorId: principal(req).user.id, action: 'student.created', target: id }],
        { session },
      );
    });
    res.status(201).json({ student: serialize(await loadStudent(id)), temporaryPassword });
  });
  router.get('/:id', async (req, res) =>
    res.json(serialize(await loadStudent(studentId(req.params.id)))),
  );
  router.patch('/:id', csrf, async (req, res) =>
    res.json(
      await updateProfile(
        studentId(req.params.id),
        updateStudentSchema.parse(req.body),
        principal(req).user.id,
      ),
    ),
  );
  for (const action of ['activate', 'deactivate', 'archive', 'reset-password'] as const) {
    router.post(`/:id/${action}`, csrf, limitIp('student-action', 40, 60000), async (req, res) => {
      z.object({})
        .strict()
        .parse(req.body ?? {});
      const id = studentId(req.params.id),
        temporaryPassword =
          action === 'reset-password' ? randomBytes(12).toString('base64url') : undefined;
      const passwordHash = temporaryPassword ? await hashPassword(temporaryPassword) : undefined;
      await mongoose.connection.transaction(async (session) => {
        const { user, profile } = await loadStudent(id, session);
        if (user.status === 'archived')
          throw new AppError(409, 'ARCHIVED', 'این شاگرد آرشیو شده است.');
        if (action === 'reset-password') {
          user.passwordHash = passwordHash!;
          user.mustChangePassword = true;
        } else {
          user.status =
            action === 'activate' ? 'active' : action === 'deactivate' ? 'inactive' : 'archived';
          if (action === 'archive') {
            user.archivedAt = new Date();
            profile.archivedAt = user.archivedAt;
          }
        }
        user.authVersion += 1;
        profile.revision += 1;
        await revoke(user._id, session);
        await user.save({ session });
        await profile.save({ session });
        await Audit.create(
          [{ actorId: principal(req).user.id, action: `student.${action}`, target: id }],
          { session },
        );
      });
      const student = serialize(await loadStudent(id));
      res.json(temporaryPassword ? { student, temporaryPassword } : student);
    });
  }
  router.get('/:id/notes', async (req, res) => {
    const id = studentId(req.params.id);
    await loadStudent(id);
    const { page, q, sort } = listQuery.parse(req.query);
    const filter = { studentId: id, ...search(q, 'text', 'authorName') };
    const [notes, total] = await Promise.all([
      CoachNote.find(filter)
        .sort(order(sort, 'authorName'))
        .skip((page - 1) * 20)
        .limit(20),
      CoachNote.countDocuments(filter),
    ]);
    res.json({
      items: notes.map((note) => ({
        id: String(note._id),
        text: note.text,
        authorName: note.authorName,
        createdAt: note.createdAt.toISOString(),
      })),
      total,
      page,
      pages: Math.ceil(total / 20),
    });
  });
  router.post('/:id/notes', csrf, async (req, res) => {
    const id = studentId(req.params.id),
      body = noteSchema.parse(req.body),
      actor = principal(req).user;
    let note;
    await mongoose.connection.transaction(async (session) => {
      const { user, profile } = await loadStudent(id, session);
      if (user.status === 'archived') throw new AppError(409, 'ARCHIVED', 'شاگرد آرشیو شده است.');
      // Touch the profile so a concurrent archive conflicts with this transaction.
      profile.revision += 1;
      await profile.save({ session });
      [note] = await CoachNote.create(
        [{ studentId: id, text: body.text, authorId: actor.id, authorName: actor.name }],
        { session },
      );
      await Audit.create([{ actorId: actor.id, action: 'student.note-added', target: id }], {
        session,
      });
    });
    res.status(201).json({
      id: String(note!._id),
      text: note!.text,
      authorName: note!.authorName,
      createdAt: note!.createdAt.toISOString(),
    });
  });
  return router;
}
export function selfProfileRouter() {
  const router = Router();
  router.use(requireRole('student'));
  router.get('/', async (req, res) =>
    res.json(serialize(await loadStudent(principal(req).user.id))),
  );
  router.patch('/', csrf, async (req, res) =>
    res.json(
      await updateProfile(
        principal(req).user.id,
        updateSelfProfileSchema.parse(req.body),
        principal(req).user.id,
      ),
    ),
  );
  return router;
}
