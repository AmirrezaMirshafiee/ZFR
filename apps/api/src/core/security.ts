import { randomBytes, createHash } from 'node:crypto';
import { argon2id, hash, verify } from 'argon2';
import type { Request, RequestHandler, Response } from 'express';
import type { AuthUser, Role } from '@zfr/shared';
import type { Config } from './config.js';
import { Session, User, RateBucket } from './models.js';
import { AppError } from './errors.js';

export const COOKIE = 'zfr_session';
export const digest = (token: string) => createHash('sha256').update(token).digest('hex');
export const hashPassword = (password: string) =>
  hash(password, { type: argon2id, memoryCost: 65536, timeCost: 3, parallelism: 1 });
export const verifyPassword = (encoded: string, password: string) => verify(encoded, password);
export type Principal = {
  user: AuthUser;
  authVersion: number;
  sessionId: string;
  csrfToken: string;
};
declare module 'express-serve-static-core' {
  interface Request {
    principal?: Principal;
  }
}
export function principal(req: Request): Principal {
  if (!req.principal) throw new AppError(401, 'UNAUTHENTICATED', 'ابتدا وارد حساب شوید.');
  return req.principal;
}
export function publicUser(user: InstanceType<typeof User>): AuthUser {
  return {
    id: String(user._id),
    name: user.name,
    mobile: user.mobile,
    role: user.role as Role,
    permissions: user.permissions,
    mustChangePassword: user.mustChangePassword,
  };
}
export async function issueSession(res: Response, user: InstanceType<typeof User>, config: Config) {
  const token = randomBytes(32).toString('base64url'),
    csrfToken = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + config.SESSION_DAYS * 86400000);
  await Session.create({
    tokenHash: digest(token),
    userId: user._id,
    authVersion: user.authVersion,
    csrfToken,
    expiresAt,
  });
  res.cookie(COOKIE, token, {
    httpOnly: true,
    secure: config.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    expires: expiresAt,
  });
  return { user: publicUser(user), csrfToken };
}
export function clearSessionCookie(res: Response, config: Config) {
  res.clearCookie(COOKIE, {
    httpOnly: true,
    secure: config.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
  });
}
export const authenticate: RequestHandler = async (req, _res, next) => {
  const token = req.cookies?.[COOKIE];
  if (typeof token !== 'string' || token.length > 200)
    throw new AppError(401, 'UNAUTHENTICATED', 'ابتدا وارد حساب شوید.');
  const session = await Session.findOne({
    tokenHash: digest(token),
    expiresAt: { $gt: new Date() },
  });
  if (!session)
    throw new AppError(401, 'UNAUTHENTICATED', 'نشست شما پایان یافته است. دوباره وارد شوید.');
  const user = await User.findOne({
    _id: session.userId,
    status: 'active',
    archivedAt: null,
    authVersion: session.authVersion,
  });
  if (!user) throw new AppError(401, 'UNAUTHENTICATED', 'دسترسی این حساب فعال نیست.');
  req.principal = {
    user: publicUser(user),
    authVersion: user.authVersion,
    sessionId: String(session._id),
    csrfToken: session.csrfToken,
  };
  next();
};
export const passwordChanged: RequestHandler = (req, _res, next) => {
  if (principal(req).user.mustChangePassword)
    throw new AppError(403, 'PASSWORD_CHANGE_REQUIRED', 'ابتدا رمز موقت را تغییر دهید.');
  next();
};
export const requireRole =
  (...roles: Role[]): RequestHandler =>
  (req, _res, next) => {
    if (!roles.includes(principal(req).user.role))
      throw new AppError(403, 'FORBIDDEN', 'به این بخش دسترسی ندارید.');
    next();
  };
export const requirePermission =
  (permission: string): RequestHandler =>
  (req, _res, next) => {
    const { user } = principal(req);
    if (
      user.role !== 'coach' &&
      !(user.role === 'assistant' && user.permissions.includes(permission))
    )
      throw new AppError(403, 'FORBIDDEN', 'به این بخش دسترسی ندارید.');
    next();
  };
export const csrf: RequestHandler = (req, _res, next) => {
  if (req.get('X-ZFR-CSRF') !== principal(req).csrfToken)
    throw new AppError(403, 'CSRF', 'درخواست معتبر نیست. صفحه را تازه‌سازی کنید.');
  next();
};
export function originGuard(config: Config): RequestHandler {
  return (req, _res, next) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.get('origin') !== config.APP_ORIGIN)
      throw new AppError(403, 'CSRF', 'مبدأ درخواست معتبر نیست.');
    next();
  };
}
export async function consumeLimit(key: string, max: number, windowMs: number) {
  const start = Math.floor(Date.now() / windowMs) * windowMs;
  const bucket = await RateBucket.findOneAndUpdate(
    { key: digest(`${key}:${start}`) },
    { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date(start + windowMs) } },
    { upsert: true, returnDocument: 'after' },
  );
  if (bucket.count > max)
    throw new AppError(429, 'RATE_LIMITED', 'تعداد تلاش‌ها زیاد است. کمی بعد دوباره تلاش کنید.');
}
export const limitIp =
  (scope: string, max: number, windowMs: number): RequestHandler =>
  async (req, res, next) => {
    try {
      await consumeLimit(`${scope}:${req.ip}`, max, windowMs);
      next();
    } catch (error) {
      res.set('Retry-After', String(Math.ceil(windowMs / 1000)));
      throw error;
    }
  };
