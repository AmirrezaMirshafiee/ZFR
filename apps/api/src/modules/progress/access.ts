import type { ClientSession } from 'mongoose';
import type { Request } from 'express';
import { objectIdSchema } from '@zfr/shared';
import { User, Audit } from '../../core/models.js';
import { AppError } from '../../core/errors.js';
import { principal } from '../../core/security.js';
export const notFound = () => new AppError(404, 'NOT_FOUND', 'این مورد در دسترس نیست.');
export const conflict = () =>
  new AppError(409, 'STALE_PROGRESS', 'اطلاعات تغییر کرده است. صفحه را تازه‌سازی کنید.');
export function owner(req: Request) {
  const actor = principal(req).user;
  return actor.role === 'student' ? actor.id : objectIdSchema.parse(req.params.studentId);
}
export async function checkStudent(id: string, session?: ClientSession) {
  const student = session
    ? await User.findOneAndUpdate(
        { _id: id, role: 'student', status: { $ne: 'archived' } },
        { $inc: { progressRevision: 1 } },
        { session, timestamps: false },
      )
    : await User.exists({ _id: id, role: 'student' });
  if (!student) throw notFound();
}
export async function audit(
  actorId: string,
  action: string,
  target: string,
  session: ClientSession,
) {
  await Audit.create([{ actorId, action: 'progress.' + action, target }], { session });
}
