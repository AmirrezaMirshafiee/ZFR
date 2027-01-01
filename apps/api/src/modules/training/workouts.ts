import mongoose, { type ClientSession } from 'mongoose';
import { Router } from 'express';
import { z } from 'zod';
import {
  editWorkoutSchema,
  startWorkoutSchema,
  emptyProgress,
  fitsWorkout,
  hasResult,
  sessionParts,
  setUnit,
  trainingItems,
  tehranDate,
  objectIdSchema,
  type ProgramInput,
  type Workout,
  type Progress,
} from '@zfr/shared';
import { csrf, principal, requireRole, limitIp } from '../../core/security.js';
import { AppError } from '../../core/errors.js';
import { User } from '../../core/models.js';
import { listQuery, search, order, pageResult } from '../../core/list.js';
import { AccessGrant, BillingPeriod, Version, Notification } from './models.js';
import { currentFreeze } from '../billing/freeze.js';
import { lockStudent } from '../billing/service.js';

import { WorkoutLog } from './workout-model.js';
type Log = InstanceType<typeof WorkoutLog>;
const elapsed = (log: Log, now: Date) =>
  log.elapsedMs + (log.runningSince ? Math.max(0, now.getTime() - log.runningSince.getTime()) : 0);
function view(log: Log): Workout {
  return {
    id: String(log._id),
    versionId: String(log.versionId),
    dayId: log.dayId,
    title: log.title,
    dayTitle: log.dayTitle,
    startedAt: log.createdAt.toISOString(),
    finishedAt: log.finishedAt?.toISOString() ?? null,
    revision: log.revision,
    running: !!log.runningSince,
    elapsedMs: elapsed(log, new Date()),
    progress: log.progress as Progress,
    movements: log.movements,
    blocks: log.blocks,
  };
}
const missing = () => new AppError(404, 'NOT_FOUND', 'جلسه در دسترس نیست.');
async function context(
  studentId: string,
  versionId: string,
  dayId: string,
  session: ClientSession | null = null,
) {
  if (!(await AccessGrant.exists({ studentId, versionId }).session(session))) throw missing();
  const version = await Version.findOne({ _id: versionId, studentId })
    .select('snapshot status')
    .session(session);
  const program = version?.snapshot as ProgramInput | undefined;
  const day = program?.days?.find((d) => d.id === dayId);
  if (!version || !program || !day) throw missing();
  const today = tehranDate();
  const hold = await currentFreeze(studentId, today, session);
  const available =
    !hold &&
    !day.isRest &&
    trainingItems(day).length > 0 &&
    version.status === 'published' &&
    program.startDate <= today &&
    program.endDate >= today &&
    !!(await BillingPeriod.exists({
      studentId,
      startDate: { $lte: today },
      endDate: { $gte: today },
      status: 'active',
    }).session(session));
  if (!available && session)
    throw new AppError(403, 'WORKOUT_LOCKED', 'برای ثبت تمرین، جلسه و عضویت باید فعال باشند.');
  return { day, program, available, resumeDate: hold?.resumeDate ?? null };
}
export function workoutsRouter() {
  const r = Router(),
    student = requireRole('student'),
    coach = requireRole('coach');
  r.get('/me/workouts/current', student, async (req, res) => {
    const studentId = principal(req).user.id,
      keys = { studentId, ...startWorkoutSchema.parse(req.query) };
    const { available, day, resumeDate } = await context(studentId, keys.versionId, keys.dayId);
    const open = await WorkoutLog.findOne({ ...keys, open: true });
    const exerciseIds = trainingItems(day)
      .map((i) => i.exerciseId)
      .filter(Boolean);
    const previous = await WorkoutLog.findOne({
      studentId,
      open: false,
      $or: [keys, { 'movements.exerciseId': { $in: exerciseIds } }],
    }).sort({ finishedAt: -1, _id: -1 });
    res.json({
      available,
      resumeDate,
      open: open ? view(open) : null,
      previous: previous ? view(previous) : null,
    });
  });
  const history = async (studentId: string, query: unknown) => {
    const q = listQuery
      .extend({ versionId: objectIdSchema.optional(), dayId: z.string().min(1).max(80).optional() })
      .parse(query);
    const where = {
      studentId,
      open: false,
      ...(q.versionId ? { versionId: q.versionId } : {}),
      ...(q.dayId ? { dayId: q.dayId } : {}),
      ...search(q.q, 'title', 'dayTitle', 'movements.name', 'progress.note'),
    };
    const limit = 5;
    const [logs, total] = await Promise.all([
      WorkoutLog.find(where)
        .sort(order(q.sort, 'title', 'finishedAt'))
        .skip((q.page - 1) * limit)
        .limit(limit),
      WorkoutLog.countDocuments(where),
    ]);
    return pageResult(logs.map(view), total, q.page, limit);
  };
  r.get('/me/workouts', student, async (req, res) => {
    res.json(await history(principal(req).user.id, req.query));
  });
  r.get('/students/:id/workouts', coach, async (req, res) => {
    res.json(await history(objectIdSchema.parse(req.params.id), req.query));
  });
  r.post('/me/workouts', student, csrf, limitIp('workout-start', 60, 60000), async (req, res) => {
    const studentId = principal(req).user.id,
      keys = { studentId, ...startWorkoutSchema.parse(req.body) };
    const log = await mongoose.connection.transaction(async (session) => {
      await lockStudent(studentId, session);
      const { day, program } = await context(studentId, keys.versionId, keys.dayId, session);
      const existing = await WorkoutLog.findOne({ ...keys, open: true }).session(session);
      if (existing) return existing;
      const movements = sessionParts(day).flatMap((part) =>
        part.items.map((i) => ({
          name: i.nameSnapshot,
          unit: setUnit(i.reps),
          stage: part.title,
          exerciseId: i.exerciseId ?? null,
        })),
      );
      const blocks = (day.blocks ?? []).map(({ format, title }) => ({ format, title }));
      return new WorkoutLog({
        ...keys,
        title: program.title,
        dayTitle: day.title,
        movements,
        blocks,
        progress: emptyProgress(day),
      }).save({ session });
    });
    res.status(201).json(view(log));
  });
  r.put('/me/workouts/:id', student, csrf, async (req, res) => {
    const user = principal(req).user,
      id = objectIdSchema.parse(req.params.id);
    const { revision, action, progress } = editWorkoutSchema.parse(req.body);
    const updated = await mongoose.connection.transaction(async (session) => {
      await lockStudent(user.id, session);
      const log = await WorkoutLog.findOne({ _id: id, studentId: user.id }).session(session);
      if (!log) throw missing();
      if (!log.open || revision !== log.revision)
        throw new AppError(
          409,
          'STALE_WORKOUT',
          'گزارش تغییر کرده است. آخرین نسخه را دریافت کنید.',
        );
      const { day } = await context(user.id, String(log.versionId), log.dayId, session);
      const now = new Date(),
        ms = elapsed(log, now);
      if (!fitsWorkout(progress, day, ms))
        throw new AppError(422, 'INVALID_SETS', 'اطلاعات ست‌ها یا زمان‌سنج با جلسه یکسان نیست.');
      const finish = action === 'finish';
      if (finish && !hasResult(progress))
        throw new AppError(422, 'EMPTY_WORKOUT', 'حداقل یک ست یا نتیجه WOD ثبت کنید.');
      if (action === 'resume' ? !!log.runningSince : !log.runningSince)
        throw new AppError(409, 'WORKOUT_STATE', 'وضعیت اجرا تغییر کرده است.');
      if (action === 'resume') log.runningSince = now;
      else {
        log.progress = progress;
        if (action === 'pause' || finish) {
          log.set('runningSince', null);
          log.elapsedMs = ms;
        }
      }
      if (finish) {
        progress.timer = null;
        log.finishedAt = now;
        log.open = false;
        const coaches = await User.find({ role: 'coach', status: 'active' })
          .select('_id')
          .session(session);
        if (coaches.length)
          await Notification.insertMany(
            coaches.map((c) => ({
              userId: c._id,
              type: 'workout.completed',
              studentId: user.id,
              message: user.name + ' گزارش «' + log.dayTitle + '» را ثبت کرد.',
              dedupeKey: 'workout:' + id + ':' + c._id,
            })),
            { session },
          );
      }
      log.revision++;
      return log.save({ session });
    });
    res.json(view(updated));
  });
  return r;
}
