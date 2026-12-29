import { recordOtp } from '../../core/operations.js';
import { Subscription } from '../notifications/push.js';
import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { randomInt, randomUUID } from 'node:crypto';
import { loginSchema, changePasswordSchema, otpRequestSchema, otpVerifySchema } from '@zfr/shared';
import type { Config } from '../../core/config.js';
import { AppError } from '../../core/errors.js';
import { User, Session, Audit, Otp } from '../../core/models.js';
import {
  authenticate,
  csrf,
  principal,
  issueSession,
  clearSessionCookie,
  hashPassword,
  verifyPassword,
  limitIp,
  consumeLimit,
  COOKIE,
  digest,
} from '../../core/security.js';
import type { SmsAdapter } from '../notifications/sms.js';

export function authRouter(config: Config, sms: SmsAdapter) {
  const router = Router();
  // Equal-cost verification for unknown accounts. The random dummy password is never used to sign in.
  const dummyHash = hashPassword(randomUUID());
  router.post('/login', limitIp('login', 30, 900000), async (req, res) => {
    const body = loginSchema.parse(req.body);
    await consumeLimit(`login-mobile:${body.mobile}`, 10, 900000);
    const user = await User.findOne({ mobile: body.mobile }).select('+passwordHash');
    const valid = await verifyPassword(user?.passwordHash ?? (await dummyHash), body.password);
    if (!user || !valid)
      throw new AppError(401, 'INVALID_CREDENTIALS', 'شماره موبایل یا رمز عبور درست نیست.');
    if (user.status !== 'active' || user.archivedAt)
      throw new AppError(403, 'ACCOUNT_INACTIVE', 'حساب شما غیرفعال است. با مربی تماس بگیرید.');
    await Audit.create({ actorId: user._id, action: 'auth.login', target: String(user._id) });
    res.json(await issueSession(res, user, config));
  });
  router.get('/me', authenticate, (req, res) => {
    const p = principal(req);
    res.json({ user: p.user, csrfToken: p.csrfToken });
  });
  router.post('/logout', async (req, res) => {
    const token = req.cookies?.[COOKIE];
    const session =
      typeof token === 'string' && token.length <= 200
        ? await Session.findOne({ tokenHash: digest(token) })
        : null;
    if (session && req.get('X-ZFR-CSRF') !== session.csrfToken)
      throw new AppError(403, 'CSRF', 'درخواست معتبر نیست. صفحه را تازه‌سازی کنید.');
    if (session) {
      await Subscription.deleteOne({ sessionId: session._id, userId: session.userId });
      await Session.deleteOne({ _id: session._id });
    }
    clearSessionCookie(res, config);
    res.set('Clear-Site-Data', '"cache", "storage"').status(204).end();
  });
  router.post(
    '/change-password',
    authenticate,
    csrf,
    limitIp('password', 10, 900000),
    async (req, res) => {
      const body = changePasswordSchema.parse(req.body),
        p = principal(req);
      const user = await User.findById(p.user.id).select('+passwordHash');
      if (!user || !(await verifyPassword(user.passwordHash, body.currentPassword)))
        throw new AppError(422, 'INVALID_PASSWORD', 'رمز فعلی درست نیست.');
      if (body.currentPassword === body.newPassword)
        throw new AppError(422, 'VALIDATION', 'رمز جدید باید متفاوت باشد.');
      const passwordHash = await hashPassword(body.newPassword);
      await mongoose.connection.transaction(async (session) => {
        const updated = await User.updateOne(
          { _id: user._id, authVersion: p.authVersion, status: 'active' },
          { $set: { passwordHash, mustChangePassword: false }, $inc: { authVersion: 1 } },
          { session },
        );
        if (!updated.modifiedCount)
          throw new AppError(409, 'CONFLICT', 'حساب تغییر کرده است. دوباره وارد شوید.');
        await Session.deleteMany({ userId: user._id }, { session });
        await Otp.deleteMany({ userId: user._id }, { session });
        await Audit.create(
          [{ actorId: user._id, action: 'auth.password-changed', target: String(user._id) }],
          { session },
        );
      });
      user.authVersion = p.authVersion + 1;
      user.mustChangePassword = false;
      res.json(await issueSession(res, user, config));
    },
  );
  router.post('/otp/request', limitIp('otp-request', 10, 900000), async (req, res) => {
    const { mobile, purpose } = otpRequestSchema
      .extend({ purpose: z.enum(['reset', 'login']).default('reset') })
      .parse(req.body);
    await consumeLimit(`otp-mobile:${mobile}`, 3, 900000);
    if (!sms.available)
      throw new AppError(
        503,
        'SMS_UNAVAILABLE',
        purpose === 'login'
          ? 'ورود پیامکی هنوز فعال نیست. با رمز عبور وارد شوید.'
          : 'بازیابی پیامکی هنوز فعال نیست. برای بازنشانی رمز با مربی تماس بگیرید.',
      );
    await consumeLimit('otp-delivery', 100, 3600000);
    const code = String(randomInt(10000, 100000)),
      codeHash = await hashPassword(code);
    // Both known and unknown numbers receive the same public response.
    const user = await User.findOne({ mobile, status: 'active', archivedAt: null });
    // Reveal enrollment only to the verified owner. A login challenge with no
    // account is never eligible for a reset or for creating a session.
    if (user || purpose === 'login') {
      const requestId = randomUUID();
      await Otp.findOneAndUpdate(
        { mobile },
        {
          userId: user?._id ?? null,
          authVersion: user?.authVersion ?? -1,
          codeHash,
          purpose,
          provider: sms.requestCode ? 'limo' : 'local',
          expiresAt: new Date(Date.now() + 120000),
          attempts: 0,
          requestedAt: new Date(),
        },
        { upsert: true },
      );
      try {
        if (sms.requestCode) await sms.requestCode(mobile);
        else
          await sms.send({
            mobile,
            template: purpose === 'login' ? 'login' : 'password-reset',
            parameters: { code },
            idempotencyKey: requestId,
          });
        await recordOtp(true);
      } catch {
        await recordOtp(false);
        await Otp.deleteOne({ mobile, codeHash });
        req.log.warn({ event: 'otp.delivery-failed' }, 'SMS delivery failed');
        if (purpose === 'login')
          throw new AppError(
            503,
            'SMS_UNAVAILABLE',
            'ارسال کد ورود انجام نشد. کمی بعد دوباره تلاش کنید.',
          );
      }
    }
    res.status(202).json({
      message:
        purpose === 'login'
          ? 'کد ورود ارسال شد.'
          : 'اگر حساب فعالی با این شماره وجود داشته باشد، کد ارسال می‌شود.',
      expiresIn: 120,
    });
  });
  router.post('/otp/verify', limitIp('otp-verify', 20, 900000), async (req, res) => {
    const login = req.body?.purpose === 'login';
    const body = login
      ? otpVerifySchema
          .omit({ newPassword: true })
          .extend({ purpose: z.literal('login') })
          .parse(req.body)
      : otpVerifySchema.parse(req.body);
    await consumeLimit(`otp-verify-mobile:${body.mobile}`, 10, 900000);
    const otp = await Otp.findOneAndUpdate(
      {
        mobile: body.mobile,
        purpose: login ? 'login' : 'reset',
        expiresAt: { $gt: new Date() },
        attempts: { $lt: 5 },
      },
      { $inc: { attempts: 1 } },
      { returnDocument: 'after' },
    ).select('+codeHash');
    let valid = false;
    try {
      valid =
        otp?.provider === 'limo'
          ? Boolean(await sms.verifyCode?.(body.mobile, body.code))
          : await verifyPassword(otp?.codeHash ?? (await dummyHash), body.code);
    } catch {
      throw new AppError(503, 'SMS_UNAVAILABLE', 'سرویس تأیید پیامک در دسترس نیست.');
    }
    if (!otp || !valid) throw new AppError(422, 'INVALID_OTP', 'کد نادرست یا منقضی شده است.');
    if (!otp.userId) {
      const consumed = await Otp.deleteOne({
        _id: otp._id,
        codeHash: otp.codeHash,
        purpose: 'login',
        userId: null,
        expiresAt: { $gt: new Date() },
      });
      if (!login || !consumed.deletedCount)
        throw new AppError(422, 'INVALID_OTP', 'کد نادرست یا منقضی شده است.');
      throw new AppError(
        403,
        'NOT_ENROLLED',
        'شما با این شماره ثبت نشده‌اید یا حسابتان فعال نیست. برای ثبت‌نام یا فعال‌سازی با مربی تماس بگیرید.',
      );
    }
    const passwordHash = 'newPassword' in body ? await hashPassword(body.newPassword) : undefined;
    let loggedIn: InstanceType<typeof User> | null = null;
    await mongoose.connection.transaction(async (session) => {
      const consumed = await Otp.deleteOne(
        { _id: otp._id, codeHash: otp.codeHash, expiresAt: { $gt: new Date() } },
        { session },
      );
      if (!consumed.deletedCount)
        throw new AppError(422, 'INVALID_OTP', 'کد نادرست یا منقضی شده است.');
      const user = await User.findOneAndUpdate(
        {
          _id: otp.userId,
          authVersion: otp.authVersion,
          mobile: body.mobile,
          status: 'active',
          archivedAt: null,
        },
        login
          ? { $set: { updatedAt: new Date() } }
          : { $set: { passwordHash, mustChangePassword: false }, $inc: { authVersion: 1 } },
        { session, returnDocument: 'after' },
      );
      if (!user) throw new AppError(422, 'INVALID_OTP', 'کد نادرست یا منقضی شده است.');
      loggedIn = user;
      if (!login) await Session.deleteMany({ userId: user._id }, { session });
      await Audit.create(
        [
          {
            actorId: user._id,
            action: login ? 'auth.otp-login' : 'auth.password-reset',
            target: String(user._id),
          },
        ],
        { session },
      );
    });
    if (login && loggedIn) {
      res.json(await issueSession(res, loggedIn, config));
      return;
    }
    clearSessionCookie(res, config);
    res.json({ message: 'رمز تغییر کرد. با رمز جدید وارد شوید.' });
  });
  return router;
}
