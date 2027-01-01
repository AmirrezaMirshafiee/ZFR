import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { makeBackup, restoreBackup } from '../src/core/backup';
import { reportFailure, recordOtp } from '../src/core/operations';
import { PDFDocument } from 'pdf-lib';
import ExcelJS from 'exceljs';
import { seedExercises, exerciseCatalog } from '../src/modules/training/catalog';
import { Assignment, ExerciseModel } from '../src/modules/training/models';
import * as webpush from 'web-push';
import { Preference, Subscription } from '../src/modules/notifications/push';
import { notify } from '../src/modules/notifications/notify';
import { DownloadLog } from '../src/modules/files/routes';
import { checkSmsReports, Delivery } from '../src/modules/notifications/delivery';
import { addDays, tehranDate, defaultPanelMessages } from '@zfr/shared';
import { configuredSmsSender } from '../src/modules/settings/studio';
import { PaymentModel } from '../src/modules/billing/models';
import { MembershipFreeze } from '../src/modules/billing/models';
import { finishDueFreezes } from '../src/modules/billing/freeze';
import { scheduleReminders } from '../src/modules/billing/reminders';
import { Version, AccessGrant, BillingPeriod, Notification } from '../src/modules/training/models';
import { generateVersionPdf } from '../src/modules/training/pdf';
import { trainingJobs } from '../src/modules/training/jobs';
import { beforeAll, afterAll, beforeEach, describe, it, expect, vi } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import sharp from 'sharp';
import type { Role } from '@zfr/shared';
import { createApp } from '../src/app';
import { loadConfig } from '../src/core/config';
import { connectDb } from '../src/core/db';
import { hashPassword } from '../src/core/security';
import { User, Session, Audit, Otp, PrivateFile, Outbox } from '../src/core/models';
import { dispatchNext, dispatchLocal, enqueue } from '../src/core/jobs/outbox';
import { assertLocalPreview, localTasks } from '../src/core/jobs/local';
import type { SmsMessage } from '../src/modules/notifications/sms';
import type { FileStorage } from '../src/modules/files/routes';
import { StudentProfile, CoachNote } from '../src/modules/students/models';
const origin = 'http://localhost:3000',
  password = 'Test-only-password-42';
let replica: MongoMemoryReplSet, app: ReturnType<typeof createApp>, encoded: string;
const sent: SmsMessage[] = [],
  objects = new Map<string, Buffer>();
const storage: FileStorage = {
  async put(key, body) {
    objects.set(key, body);
  },
  async remove(key) {
    objects.delete(key);
  },
  async signedUrl(key) {
    return `https://private.example/${key}?expires=300`;
  },
};
const sms = {
  available: true,
  async send(message: SmsMessage) {
    sent.push(message);
  },
};
async function user(role: Role = 'student', extra: Record<string, unknown> = {}) {
  return User.create({
    name: 'کاربر آزمایشی',
    mobile: '09123456789',
    passwordHash: encoded,
    role,
    mustChangePassword: false,
    ...extra,
  });
}
async function login(
  agent: ReturnType<typeof request.agent>,
  mobile = '09123456789',
  pass = password,
) {
  return agent.post('/api/v1/auth/login').set('Origin', origin).send({ mobile, password: pass });
}
beforeAll(async () => {
  replica = await MongoMemoryReplSet.create({
    binary: {
      version: '8.2.2',
      ...(process.env.MONGOMS_SYSTEM_BINARY
        ? { systemBinary: process.env.MONGOMS_SYSTEM_BINARY }
        : {}),
    },
    replSet: { count: 1 },
  });
  await connectDb(replica.getUri('zfr_test'));
  app = createApp(
    loadConfig({ NODE_ENV: 'test', APP_ORIGIN: origin, MONGODB_URI: replica.getUri('zfr_test') }),
    { sms, storage },
  );
  encoded = await hashPassword(password);
});
beforeEach(async () => {
  await Promise.all(
    Object.values(mongoose.connection.collections).map((collection) => collection.deleteMany({})),
  );
  sent.length = 0;
  objects.clear();
});
afterAll(async () => {
  await mongoose.disconnect();
  if (replica) await replica.stop();
});
describe('local preview tasks', () => {
  it('requires a direct local database and a development origin with local storage', () => {
    const config = loadConfig({
      MONGODB_URI: 'mongodb://127.0.0.1:27018/zfr?replicaSet=rs0&directConnection=true',
      FILE_STORAGE: 'local',
    });
    expect(() => assertLocalPreview(config)).not.toThrow();
    for (const change of [
      { NODE_ENV: 'production' as const },
      { APP_ORIGIN: 'https://example.test' },
      { FILE_STORAGE: 's3' as const },
      { MONGODB_URI: 'mongodb://127.0.0.1/zfr' },
      { MONGODB_URI: 'mongodb://outside.test/zfr?directConnection=true' },
    ])
      expect(() => assertLocalPreview({ ...config, ...change })).toThrow();
  });
  it('leaves queued and abandoned external deliveries untouched even in sending hours', async () => {
    const now = new Date('2030-01-02T09:00:00Z');
    const events = ['sms.notification', 'push.notification', 'future.channel'];
    await Outbox.insertMany(
      events.flatMap((event) => [
        { event, dedupeKey: event, payload: {}, runAt: now },
        {
          event,
          dedupeKey: event + '-stale',
          payload: {},
          status: 'processing',
          attempts: 3,
          runAt: now,
          lockedUntil: new Date(now.valueOf() - 10_000),
        },
      ]),
    );
    const before = await Outbox.find().sort({ _id: 1 }).lean();
    const jobs = { handle: vi.fn(), failed: vi.fn() };
    expect(await dispatchLocal(jobs, now)).toBe(false);
    expect(jobs.failed).not.toHaveBeenCalled();
    expect(jobs.handle).not.toHaveBeenCalled();
    expect(await Outbox.find().sort({ _id: 1 }).lean()).toEqual(before);
    const tasks = localTasks(storage);
    const preview = createApp(
      loadConfig({ NODE_ENV: 'test', MONGODB_URI: replica.getUri('zfr_test') }),
      { storage, sms, localStatus: tasks.status },
    );
    const coach = request.agent(preview);
    await user('coach');
    await login(coach);
    const path = '/api/v1/settings/operations';
    expect((await coach.get(path)).body).toMatchObject({
      workerActive: false,
      freezeActive: false,
      localOnly: true,
      queued: 0,
      deferred: 6,
    });
    tasks.start();
    tasks.start();
    await tasks.stop();
    expect((await coach.get(path)).body).toMatchObject({
      workerActive: true,
      freezeActive: true,
      localOnly: true,
      queued: 0,
      deferred: 6,
    });
    tasks.status.resume = new Date(Date.now() - 180000);
    expect((await coach.get(path)).body).toMatchObject({ workerActive: true, freezeActive: false });
    expect(sent).toHaveLength(0);
  });
});
describe('authentication and authorization', () => {
  it('creates an HttpOnly session from a Persian mobile and returns no credential material', async () => {
    await user();
    const agent = request.agent(app);
    const response = await login(agent, '۰۹۱۲۳۴۵۶۷۸۹');
    expect(response.status).toBe(200);
    expect(response.headers['set-cookie']![0]).toContain('HttpOnly');
    expect(response.headers['set-cookie']![0]).toContain('SameSite=Lax');
    expect(response.body.user.passwordHash).toBeUndefined();
    expect(response.body.csrfToken).toBeTruthy();
    expect((await agent.get('/api/v1/auth/me')).body.user.mobile).toBe('09123456789');
    expect(await Session.countDocuments()).toBe(1);
    expect(await Audit.countDocuments({ action: 'auth.login' })).toBe(1);
  });
  it('rejects wrong passwords and unknown numbers with the same error', async () => {
    await user();
    const a = await login(request.agent(app), '09123456789', 'wrong');
    const b = await login(request.agent(app), '09999999999', 'wrong');
    expect(a.status).toBe(401);
    expect(a.body).toEqual(b.body);
  });
  it.each(['inactive', 'archived'])('blocks %s accounts', async (status) => {
    await user('student', { status });
    expect((await login(request.agent(app))).status).toBe(403);
    expect(await Session.countDocuments()).toBe(0);
  });
  it('blocks students from coach API with 403', async () => {
    await user();
    const agent = request.agent(app);
    await login(agent);
    expect((await agent.get('/api/v1/coach/overview')).status).toBe(403);
    expect((await agent.get('/api/v1/me/overview')).status).toBe(200);
  });
  it('requires explicit assistant permissions', async () => {
    const u = await user('assistant');
    const agent = request.agent(app);
    await login(agent);
    expect((await agent.get('/api/v1/coach/overview')).status).toBe(403);
    await User.updateOne({ _id: u._id }, { permissions: ['dashboard:read'] });
    expect((await agent.get('/api/v1/coach/overview')).status).toBe(200);
    expect((await agent.get('/api/v1/me/overview')).status).toBe(403);
  });
  it('checks status and expiration on every request without waiting for TTL cleanup', async () => {
    const u = await user();
    const agent = request.agent(app);
    await login(agent);
    await User.updateOne({ _id: u._id }, { status: 'inactive' });
    expect((await agent.get('/api/v1/auth/me')).status).toBe(401);
    await User.updateOne({ _id: u._id }, { status: 'active' });
    await Session.updateMany({}, { expiresAt: new Date(0) });
    expect((await agent.get('/api/v1/auth/me')).status).toBe(401);
  });
  it('requires temporary password rotation server-side, invalidates all old sessions, and rotates CSRF', async () => {
    await user('student', { mustChangePassword: true });
    const agent = request.agent(app),
      other = request.agent(app);
    const auth = await login(agent);
    await login(other);
    expect((await agent.get('/api/v1/me/overview')).body.error.code).toBe(
      'PASSWORD_CHANGE_REQUIRED',
    );
    const changed = await agent
      .post('/api/v1/auth/change-password')
      .set('Origin', origin)
      .set('X-ZFR-CSRF', auth.body.csrfToken)
      .send({ currentPassword: password, newPassword: 'new-secure-password-54' });
    expect(changed.status).toBe(200);
    expect(changed.body.csrfToken).not.toBe(auth.body.csrfToken);
    expect(changed.body.user.mustChangePassword).toBe(false);
    expect((await other.get('/api/v1/auth/me')).status).toBe(401);
    expect((await agent.get('/api/v1/me/overview')).status).toBe(200);
    expect((await login(request.agent(app))).status).toBe(401);
  });
  it('rejects short passwords and wrong current passwords', async () => {
    await user();
    const agent = request.agent(app),
      auth = await login(agent);
    for (const body of [
      { currentPassword: password, newPassword: 'short' },
      { currentPassword: 'wrong', newPassword: 'new-secure-password-54' },
    ]) {
      expect(
        (
          await agent
            .post('/api/v1/auth/change-password')
            .set('Origin', origin)
            .set('X-ZFR-CSRF', auth.body.csrfToken)
            .send(body)
        ).status,
      ).toBe(422);
    }
  });
  it('rejects absent/foreign Origin and missing CSRF tokens', async () => {
    await user();
    const agent = request.agent(app);
    expect(
      (await agent.post('/api/v1/auth/login').send({ mobile: '09123456789', password })).status,
    ).toBe(403);
    const auth = await login(agent);
    expect(
      (
        await agent
          .post('/api/v1/auth/logout')
          .set('Origin', 'https://evil.example')
          .set('X-ZFR-CSRF', auth.body.csrfToken)
      ).status,
    ).toBe(403);
    expect((await agent.post('/api/v1/auth/logout').set('Origin', origin)).status).toBe(403);
  });
  it('logs out and revokes the cookie even if replayed', async () => {
    await user();
    const agent = request.agent(app),
      auth = await login(agent);
    const cookie = auth.headers['set-cookie']![0]!.split(';')[0]!;
    expect(
      (
        await agent
          .post('/api/v1/auth/logout')
          .set('Origin', origin)
          .set('X-ZFR-CSRF', auth.body.csrfToken)
      ).status,
    ).toBe(204);
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', cookie)).status).toBe(401);
  });
  it('can log out after deactivation, expiration or prior session deletion', async () => {
    const u = await user();
    const agent = request.agent(app),
      auth = await login(agent);
    await User.updateOne({ _id: u._id }, { status: 'inactive' });
    await Session.updateMany({}, { expiresAt: new Date(0) });
    const logout = () =>
      agent
        .post('/api/v1/auth/logout')
        .set('Origin', origin)
        .set('X-ZFR-CSRF', auth.body.csrfToken);
    expect((await logout()).status).toBe(204);
    expect((await logout()).status).toBe(204);
    expect(await Session.countDocuments()).toBe(0);
  });
  it('rate limits repeated login attempts', async () => {
    await user();
    const agent = request.agent(app);
    for (let i = 0; i < 10; i++)
      expect((await login(agent, '09123456789', 'wrong')).status).toBe(401);
    expect((await login(agent)).status).toBe(429);
  });
  it('returns structured errors for invalid JSON and missing resources', async () => {
    expect(
      (
        await request(app)
          .post('/api/v1/auth/login')
          .set('Origin', origin)
          .set('Content-Type', 'application/json')
          .send('{')
      ).body.error.code,
    ).toBe('BAD_REQUEST');
    expect((await request(app).get('/missing')).status).toBe(404);
    expect((await request(app).get('/health')).body.status).toBe('ok');
  });
});
describe('password recovery', () => {
  it('invalidates an outstanding OTP after password change or credential version change', async () => {
    const u = await user();
    const agent = request.agent(app);
    const auth = await login(agent);
    await request(app)
      .post('/api/v1/auth/otp/request')
      .set('Origin', origin)
      .send({ mobile: u.mobile });
    const code = sent[0]!.parameters.code!;
    const changed = await agent
      .post('/api/v1/auth/change-password')
      .set('Origin', origin)
      .set('X-ZFR-CSRF', auth.body.csrfToken)
      .send({ currentPassword: password, newPassword: 'new-password-after-otp' });
    expect(changed.status).toBe(200);
    expect(await Otp.countDocuments()).toBe(0);
    expect(
      (
        await request(app)
          .post('/api/v1/auth/otp/verify')
          .set('Origin', origin)
          .send({ mobile: u.mobile, code, newPassword: 'stale-otp-password-99' })
      ).status,
    ).toBe(422);
    await request(app)
      .post('/api/v1/auth/otp/request')
      .set('Origin', origin)
      .send({ mobile: u.mobile });
    await User.updateOne({ _id: u._id }, { $inc: { authVersion: 1 } });
    expect(
      (
        await request(app).post('/api/v1/auth/otp/verify').set('Origin', origin).send({
          mobile: u.mobile,
          code: sent[1]!.parameters.code!,
          newPassword: 'stale-version-password',
        })
      ).status,
    ).toBe(422);
  });
  it('returns the same response for known/unknown numbers, keeps OTP hashed, and consumes it once', async () => {
    await user();
    const agent = request.agent(app);
    await login(agent);
    const a = await request(app)
      .post('/api/v1/auth/otp/request')
      .set('Origin', origin)
      .send({ mobile: '09123456789' });
    const b = await request(app)
      .post('/api/v1/auth/otp/request')
      .set('Origin', origin)
      .send({ mobile: '09999999999' });
    expect(a.status).toBe(202);
    expect(a.body).toEqual(b.body);
    expect(sent).toHaveLength(1);
    const code = sent[0]!.parameters.code!;
    expect((await Otp.findOne().select('+codeHash'))!.codeHash).not.toContain(code);
    const body = { mobile: '09123456789', code, newPassword: 'reset-new-password-23' };
    expect(
      (await request(app).post('/api/v1/auth/otp/verify').set('Origin', origin).send(body)).status,
    ).toBe(200);
    expect((await agent.get('/api/v1/auth/me')).status).toBe(401);
    expect(
      (await request(app).post('/api/v1/auth/otp/verify').set('Origin', origin).send(body)).status,
    ).toBe(422);
    expect((await login(request.agent(app), body.mobile, body.newPassword)).status).toBe(200);
  });
  it('rejects expired OTP and locks a code after five attempts', async () => {
    await user();
    await request(app)
      .post('/api/v1/auth/otp/request')
      .set('Origin', origin)
      .send({ mobile: '09123456789' });
    const verify = (code: string) =>
      request(app)
        .post('/api/v1/auth/otp/verify')
        .set('Origin', origin)
        .send({ mobile: '09123456789', code, newPassword: 'reset-new-password-23' });
    for (let i = 0; i < 5; i++) expect((await verify('00000')).status).toBe(422);
    expect((await verify(sent[0]!.parameters.code!)).status).toBe(422);
    await Otp.updateMany({}, { attempts: 0, expiresAt: new Date(0) });
    expect((await verify(sent[0]!.parameters.code!)).status).toBe(422);
  });
  it('never exposes delivery errors as account-existence information', async () => {
    const failing = createApp(loadConfig({ NODE_ENV: 'test', MONGODB_URI: replica.getUri() }), {
      sms: {
        available: true,
        async send() {
          throw new Error('provider failure');
        },
      },
      storage,
    });
    await user();
    const known = await request(failing)
      .post('/api/v1/auth/otp/request')
      .set('Origin', origin)
      .send({ mobile: '09123456789' });
    expect(known.status).toBe(202);
    expect(await Otp.countDocuments()).toBe(0);
  });
});
describe('private files', () => {
  it('returns validation errors for truncated file headers instead of a server error', async () => {
    await user();
    const agent = request.agent(app),
      auth = await login(agent);
    const response = await agent
      .post('/api/v1/files')
      .set('Origin', origin)
      .set('X-ZFR-CSRF', auth.body.csrfToken)
      .field('kind', 'avatar')
      .attach('file', Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), 'truncated.png');
    expect(response.status).toBe(422);
  });
  it('enforces ownership and keeps program PDF closed until grants exist', async () => {
    const u = await user(),
      other = await user('student', { mobile: '09999999999' });
    const agent = request.agent(app);
    await login(agent);
    const own = await PrivateFile.create({
      ownerStudentId: u._id,
      uploadedBy: u._id,
      kind: 'receipt',
      key: 'r/own.pdf',
      mime: 'application/pdf',
      size: 20,
    });
    const foreign = await PrivateFile.create({
      ownerStudentId: other._id,
      uploadedBy: other._id,
      kind: 'receipt',
      key: 'r/foreign.pdf',
      mime: 'application/pdf',
      size: 20,
    });
    const program = await PrivateFile.create({
      ownerStudentId: u._id,
      uploadedBy: u._id,
      kind: 'pdf',
      key: 'p/program.pdf',
      mime: 'application/pdf',
      size: 20,
    });
    expect((await agent.get(`/api/v1/files/${own._id}/url`)).body.expiresIn).toBe(300);
    expect((await agent.get(`/api/v1/files/${foreign._id}/url`)).status).toBe(404);
    expect((await agent.get(`/api/v1/files/${program._id}/url`)).status).toBe(404);
    expect((await agent.get('/api/v1/files/not-an-id/url')).status).toBe(404);
  });
  it('validates actual file bytes and prevents assigning another owner', async () => {
    await user();
    const agent = request.agent(app),
      auth = await login(agent);
    const response = await agent
      .post('/api/v1/files')
      .set('Origin', origin)
      .set('X-ZFR-CSRF', auth.body.csrfToken)
      .field('kind', 'avatar')
      .attach('file', Buffer.from('<script>alert(1)</script>'), {
        filename: 'avatar.png',
        contentType: 'image/png',
      });
    expect(response.status).toBe(422);
    expect(objects.size).toBe(0);
    const forbidden = await agent
      .post('/api/v1/files')
      .set('Origin', origin)
      .set('X-ZFR-CSRF', auth.body.csrfToken)
      .field('kind', 'avatar')
      .field('ownerStudentId', 'aaaaaaaaaaaaaaaaaaaaaaaa')
      .attach('file', Buffer.from('fake'), 'avatar.png');
    expect(forbidden.status).toBe(403);
  });
  it('accepts a real image, strips metadata, and ignores the filename', async () => {
    await user();
    const agent = request.agent(app),
      auth = await login(agent);
    const png = await sharp({
      create: { width: 10, height: 10, channels: 3, background: '#ff7e39' },
    })
      .png()
      .toBuffer();
    const response = await agent
      .post('/api/v1/files')
      .set('Origin', origin)
      .set('X-ZFR-CSRF', auth.body.csrfToken)
      .field('kind', 'avatar')
      .attach('file', png, { filename: 'unsafe.html', contentType: 'text/html' });
    expect(response.status).toBe(201);
    expect(response.body.mime).toBe('image/webp');
    expect(objects.size).toBe(1);
    expect((await sharp([...objects.values()][0]!).metadata()).exif).toBeUndefined();
  });
  it('rebuilds receipts from visible pixels only, rejecting damaged documents and nonreceipt PDFs', async () => {
    await user();
    const agent = request.agent(app),
      auth = await login(agent);
    const send = (buf: Buffer, kind = 'receipt') =>
      agent
        .post('/api/v1/files')
        .set('Origin', origin)
        .set('X-ZFR-CSRF', auth.body.csrfToken)
        .field('kind', kind)
        .attach('file', buf, 'receipt.pdf');
    const pdf = await PDFDocument.create();
    pdf.setTitle('private-source-metadata');
    pdf.addPage().drawText('Receipt test');
    pdf.addPage().drawText('Page two');
    const source = Buffer.from(await pdf.save());
    await send(source, 'avatar').expect(422);
    await send(source.subarray(0, 200)).expect(422);
    await send(Buffer.from('%PDF-1.6\n%%EOF')).expect(422);
    while (pdf.getPageCount() < 11) pdf.addPage();
    await send(Buffer.from(await pdf.save())).expect(422);
    expect(objects.size).toBe(0);
    const result = await send(source).expect(201);
    expect(result.body.mime).toBe('application/pdf');
    const saved = [...objects.values()][0]!;
    expect(saved.equals(source)).toBe(false);
    const output = await PDFDocument.load(saved);
    expect(output.getPageCount()).toBe(2);
    expect(output.getTitle()).toBeUndefined();
  });
  it('validates owner fields, rejects unsupported forms and preserves coach avatar uploads', async () => {
    await user('coach');
    const student = await user('student', { mobile: '09123456000' }),
      agent = request.agent(app),
      auth = await login(agent);
    const send = () =>
      agent.post('/api/v1/files').set('Origin', origin).set('X-ZFR-CSRF', auth.body.csrfToken);
    const png = await sharp({ create: { width: 12, height: 10, channels: 3, background: 'black' } })
      .png()
      .toBuffer();
    await send().send({ kind: 'avatar' }).expect(415);
    await send()
      .field('kind', 'media')
      .field('other', 'invalid')
      .attach('file', png, 'x.png')
      .expect(422);
    await send()
      .field('kind', 'media')
      .attach('file', png, 'a.png')
      .attach('file', png, 'b.png')
      .expect(422);
    await send()
      .field('kind', 'avatar')
      .field('ownerStudentId', String(student._id))
      .attach('file', png, 'profile.png')
      .expect(201);
    expect(await PrivateFile.countDocuments()).toBe(1);
  });
  it('rejects files larger than 5MB', async () => {
    await user();
    const agent = request.agent(app),
      auth = await login(agent);
    const response = await agent
      .post('/api/v1/files')
      .set('Origin', origin)
      .set('X-ZFR-CSRF', auth.body.csrfToken)
      .field('kind', 'receipt')
      .attach('file', Buffer.alloc(5 * 1024 * 1024 + 1), 'large.pdf');
    expect(response.status).toBe(422);
    expect(objects.size).toBe(0);
  });
});
describe('transactional outbox', () => {
  const now = new Date('2026-12-24T08:00:00Z');
  async function queue(key: string) {
    await mongoose.connection.transaction(async (session) => {
      await enqueue(
        'sms.notification',
        { mobile: '09123456789', template: 'notice', parameters: {} },
        key,
        session,
      );
    });
    await Outbox.updateMany({}, { runAt: now });
  }
  it('records an operator block without sending the message twice', async () => {
    const coach = await user('coach');
    const notice = await Notification.create({
      userId: coach._id,
      type: 'program.published',
      dedupeKey: 'one',
      message: 'اعلان',
    });
    await queue('reported');
    await Delivery.create({ notificationId: notice._id, dedupeKey: 'reported' });
    let sends = 0;
    const provider = {
      available: true,
      async send() {
        sends++;
        return { providerId: '147852' };
      },
      async blockedIds(ids: string[]) {
        expect(ids).toEqual(['147852']);
        return new Set(ids);
      },
    };
    await dispatchNext(provider, now);
    expect((await Delivery.findOne())?.status).toBe('sent');
    await checkSmsReports(provider, now);
    expect((await Delivery.findOne())?.status).toBe('sent');
    const later = new Date(now.valueOf() + 120000);
    await checkSmsReports(provider, later);
    await checkSmsReports(provider, later);
    expect((await Delivery.findOne())?.error).toBe('OPERATOR_BLOCKED');
    expect(await Notification.countDocuments({ type: 'sms.failed' })).toBe(1);
    expect(await dispatchNext(provider, later)).toBe(false);
    expect(sends).toBe(1);
    const agent = request.agent(app);
    await login(agent);
    const result = await agent.get('/api/v1/notifications/deliveries').expect(200);
    expect(result.body.items[0].reason).toContain('مسدود');
    expect(result.text).not.toContain('147852');
  });
  it('limits report polls and never turns an unknown status into a new send', async () => {
    await Delivery.create({
      dedupeKey: 'unknown',
      notificationId: new mongoose.Types.ObjectId(),
      providerId: '12',
      nextStatusAt: now,
      status: 'sent',
    });
    let checks = 0;
    const provider = {
      available: true,
      async send() {
        throw Error('must not send');
      },
      async blockedIds() {
        checks++;
        return new Set<string>();
      },
    };
    for (let i = 0; i < 5; i++)
      await checkSmsReports(provider, new Date(now.valueOf() + i * 3600000));
    expect(checks).toBe(3);
    const saved = await Delivery.findOne();
    expect(saved?.status).toBe('sent');
    expect(saved?.nextStatusAt).toBeUndefined();
    expect(saved?.providerId).toBeUndefined();
  });
  it('deduplicates enqueue and delivers once', async () => {
    await queue('same');
    await queue('same');
    expect(await Outbox.countDocuments()).toBe(1);
    await dispatchNext(sms, now);
    expect(await dispatchNext(sms, now)).toBe(false);
    expect(sent).toHaveLength(1);
  });
  it('retries with a stable idempotency key and stops after three failures', async () => {
    await queue('retry');
    const calls: string[] = [];
    const failing = {
      available: true,
      async send(m: SmsMessage) {
        calls.push(m.idempotencyKey);
        throw new Error('offline');
      },
    };
    for (let i = 0; i < 3; i++) {
      await Outbox.updateMany({}, { runAt: now });
      await dispatchNext(failing, now);
    }
    expect(calls).toEqual(['retry', 'retry', 'retry']);
    expect((await Outbox.findOne())!.status).toBe('failed');
    expect(await dispatchNext(failing, now)).toBe(false);
  });
  it('respects quiet hours and only one concurrent worker claims a job', async () => {
    await queue('claim');
    expect(await dispatchNext(sms, new Date('2026-12-24T01:00:00Z'))).toBe(false);
    await Promise.all([dispatchNext(sms, now), dispatchNext(sms, now)]);
    expect(sent).toHaveLength(1);
  });
  it('recovers abandoned leases while honoring the three-attempt maximum', async () => {
    await queue('abandoned');
    await Outbox.updateOne(
      { dedupeKey: 'abandoned' },
      { status: 'processing', attempts: 1, lockedUntil: new Date(0) },
    );
    expect(await dispatchNext(sms, now)).toBe(true);
    expect(sent).toHaveLength(1);
    await queue('exhausted');
    await Outbox.updateOne(
      { dedupeKey: 'exhausted' },
      { status: 'processing', attempts: 3, lockedUntil: new Date(0) },
    );
    expect(await dispatchNext(sms, now)).toBe(false);
    expect(sent).toHaveLength(1);
    expect((await Outbox.findOne({ dedupeKey: 'exhausted' }))!.status).toBe('failed');
  });
});

describe('student management', () => {
  async function coach() {
    await user('coach');
    const agent = request.agent(app),
      auth = await login(agent);
    const post = (path: string, body: Record<string, unknown> = {}) =>
      agent
        .post(`/api/v1${path}`)
        .set('Origin', origin)
        .set('X-ZFR-CSRF', auth.body.csrfToken)
        .send(body);
    const patch = (path: string, body: Record<string, unknown>) =>
      agent
        .patch(`/api/v1${path}`)
        .set('Origin', origin)
        .set('X-ZFR-CSRF', auth.body.csrfToken)
        .send(body);
    const create = (extra: Record<string, unknown> = {}) =>
      post('/students', { name: 'علی کریمی', mobile: '09121112222', ...extra });
    return { agent, auth, post, patch, create };
  }
  it('creates an atomic profile/account and returns a usable temporary password only once', async () => {
    const c = await coach(),
      result = await c.create({ feeOverride: 18000000, defaultDuration: 3 });
    expect(result.status).toBe(201);
    expect(result.body.temporaryPassword).toHaveLength(16);
    expect(result.body.student).toMatchObject({
      mobile: '09121112222',
      feeOverride: 18000000,
      defaultDuration: 3,
      status: 'active',
    });
    const account = await User.findById(result.body.student.id).select('+passwordHash');
    expect(account!.passwordHash).toMatch(/^\$argon2id\$/);
    expect(account!.passwordHash).not.toContain(result.body.temporaryPassword);
    const student = request.agent(app),
      auth = await login(student, '09121112222', result.body.temporaryPassword);
    expect(auth.status).toBe(200);
    expect(auth.body.user.mustChangePassword).toBe(true);
    expect((await student.get('/api/v1/me/profile')).status).toBe(403);
    const detail = await c.agent.get(`/api/v1/students/${account!._id}`);
    expect(JSON.stringify(detail.body)).not.toMatch(
      /password|authVersion|csrfToken|permissions|coachNotes/i,
    );
    expect(await StudentProfile.countDocuments()).toBe(1);
  });
  it('rejects duplicate normalized numbers, including concurrent creates, without orphan profiles', async () => {
    const c = await coach();
    const results = await Promise.all([c.create(), c.create({ mobile: '+98 912 111 2222' })]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(results.find((r) => r.status === 409)!.body.error.code).toBe('DUPLICATE_MOBILE');
    expect((await c.create({ mobile: '۰۹۱۲۱۱۱۲۲۲۲' })).status).toBe(409);
    expect(await User.countDocuments({ role: 'student' })).toBe(1);
    expect(await StudentProfile.countDocuments()).toBe(1);
    expect(await Audit.countDocuments({ action: 'student.created' })).toBe(1);
  });
  it('supports normalized and literal search, filters, stable pagination and invalid-query rejection', async () => {
    const c = await coach();
    await c.create();
    await c.create({ name: 'سارا نمونه', mobile: '09121112223', type: 'online' });
    const query = (q: Record<string, unknown>) => c.agent.get('/api/v1/students').query(q);
    expect((await query({ q: 'علي كريمي' })).body.total).toBe(1);
    expect((await query({ q: '۰۹۱۲۱۱۱' })).body.total).toBe(2);
    expect((await query({ q: '+989121112222' })).body.total).toBe(1);
    expect((await query({ q: '.*' })).body.total).toBe(0);
    expect((await query({ q: '()' })).body.total).toBe(0);
    expect((await query({ type: 'online' })).body.items[0].name).toBe('سارا نمونه');
    const a = await query({ page: 1, limit: 1 }),
      b = await query({ page: 2, limit: 1 });
    expect(a.body.pages).toBe(2);
    expect(a.body.items[0].id).not.toBe(b.body.items[0].id);
    expect((await query({ page: 0 })).status).toBe(422);
    expect((await query({ unknown: 'value' })).status).toBe(422);
    expect(JSON.stringify(a.body)).not.toMatch(/password|authVersion|permissions|coachNotes/i);
  });
  it('validates edits, prevents stale overwrites and rolls back duplicate mobile edits', async () => {
    const c = await coach(),
      first = await c.create(),
      second = await c.create({ mobile: '09121112223' });
    const path = `/students/${first.body.student.id}`;
    expect((await c.patch(path, { revision: 0, mobile: second.body.student.mobile })).status).toBe(
      409,
    );
    expect((await c.patch(path, { revision: 0, feeOverride: -1 })).status).toBe(422);
    expect((await c.patch(path, { revision: 0, birthDate: '2001-02-29' })).status).toBe(422);
    expect(
      (await c.patch(path, { revision: 0, name: 'نام تازه', feeOverride: 0, defaultDuration: 6 }))
        .status,
    ).toBe(200);
    const stale = await c.patch(path, { revision: 0, name: 'نام قدیمی' });
    expect(stale.status).toBe(409);
    const current = await c.agent.get(`/api/v1${path}`);
    expect(current.body).toMatchObject({
      name: 'نام تازه',
      mobile: '09121112222',
      feeOverride: 0,
      defaultDuration: 6,
      revision: 1,
    });
    expect((await User.findById(first.body.student.id))!.name).toBe('نام تازه');
    expect((await c.agent.get('/api/v1/students/not-an-id')).status).toBe(404);
  });
  it('serializes competing edits so only one matching revision wins', async () => {
    const c = await coach(),
      result = await c.create(),
      path = `/students/${result.body.student.id}`;
    const responses = await Promise.all([
      c.patch(path, { revision: 0, name: 'نام اول' }),
      c.patch(path, { revision: 0, name: 'نام دوم' }),
    ]);
    expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await StudentProfile.findOne())!.revision).toBe(1);
  });
  it.each(['student', 'assistant'] as const)(
    'forbids %s from coach profiles and notes',
    async (role) => {
      await user(role, { permissions: ['dashboard:read', 'files:read', 'files:write'] });
      const agent = request.agent(app),
        auth = await login(agent),
        id = 'aaaaaaaaaaaaaaaaaaaaaaaa';
      for (const path of ['/students', `/students/${id}`, `/students/${id}/notes`])
        expect((await agent.get(`/api/v1${path}`)).status).toBe(403);
      expect(
        (
          await agent
            .post('/api/v1/students')
            .set('Origin', origin)
            .set('X-ZFR-CSRF', auth.body.csrfToken)
            .send({ name: 'نام تازه', mobile: '09121112222' })
        ).status,
      ).toBe(403);
    },
  );
  it('allows only personal self edits and never exposes private coach notes in student responses', async () => {
    const c = await coach(),
      result = await c.create(),
      id = result.body.student.id;
    await User.updateOne({ _id: id }, { mustChangePassword: false });
    await c.post(`/students/${id}/notes`, { text: 'محرمانه: فقط مربی' });
    const student = request.agent(app),
      auth = await login(student, '09121112222', result.body.temporaryPassword);
    const patch = (body: Record<string, unknown>) =>
      student
        .patch('/api/v1/me/profile')
        .set('Origin', origin)
        .set('X-ZFR-CSRF', auth.body.csrfToken)
        .send(body);
    const own = await student.get('/api/v1/me/profile');
    expect(own.status).toBe(200);
    for (const extra of [
      { mobile: '09999999999' },
      { feeOverride: 0 },
      { role: 'coach' },
      { status: 'active' },
      { defaultDuration: 12 },
      { type: 'online' },
      { userId: c.auth.body.user.id },
    ])
      expect((await patch({ revision: own.body.revision, ...extra })).status).toBe(422);
    expect(
      (
        await patch({
          revision: own.body.revision,
          name: 'نام انتخابی شاگرد',
          goal: 'افزایش قدرت',
          weightKg: 75.5,
        })
      ).status,
    ).toBe(200);
    for (const path of ['/me/profile', '/me/overview', '/auth/me']) {
      const response = await student.get(`/api/v1${path}`);
      expect(response.status).toBe(200);
      expect(JSON.stringify(response.body)).not.toMatch(
        /محرمانه|coachNotes|authorName|passwordHash/,
      );
    }
    expect((await student.get(`/api/v1/students/${id}/notes`)).status).toBe(403);
  });
  it('invalidates live sessions and OTP on mobile changes and reset-password', async () => {
    const c = await coach(),
      result = await c.create(),
      id = result.body.student.id;
    await User.updateOne({ _id: id }, { mustChangePassword: false });
    const student = request.agent(app);
    await login(student, '09121112222', result.body.temporaryPassword);
    await request(app)
      .post('/api/v1/auth/otp/request')
      .set('Origin', origin)
      .send({ mobile: '09121112222' });
    expect(await Otp.countDocuments({ userId: id })).toBe(1);
    expect((await c.patch(`/students/${id}`, { revision: 0, mobile: '09121112224' })).status).toBe(
      200,
    );
    expect((await student.get('/api/v1/auth/me')).status).toBe(401);
    expect(await Otp.countDocuments({ userId: id })).toBe(0);
    await login(student, '09121112224', result.body.temporaryPassword);
    const reset = await c.post(`/students/${id}/reset-password`);
    expect(reset.status).toBe(200);
    expect((await student.get('/api/v1/auth/me')).status).toBe(401);
    expect((await login(student, '09121112224', result.body.temporaryPassword)).status).toBe(401);
    const auth = await login(student, '09121112224', reset.body.temporaryPassword);
    expect(auth.body.user.mustChangePassword).toBe(true);
    expect((await student.get('/api/v1/me/profile')).status).toBe(403);
  });
  it('deactivates/re-activates accounts and archives without deleting any history', async () => {
    const c = await coach(),
      result = await c.create(),
      id = result.body.student.id;
    await User.updateOne({ _id: id }, { mustChangePassword: false });
    await c.post(`/students/${id}/notes`, { text: 'سابقه محفوظ' });
    const file = await PrivateFile.create({
      ownerStudentId: id,
      uploadedBy: id,
      kind: 'avatar',
      key: 'avatar/keep.webp',
      mime: 'image/webp',
      size: 10,
    });
    const student = request.agent(app);
    await login(student, '09121112222', result.body.temporaryPassword);
    expect((await c.post(`/students/${id}/deactivate`)).body.status).toBe('inactive');
    expect((await student.get('/api/v1/auth/me')).status).toBe(401);
    expect((await login(student, '09121112222', result.body.temporaryPassword)).status).toBe(403);
    expect((await c.post(`/students/${id}/activate`)).body.status).toBe('active');
    expect((await login(student, '09121112222', result.body.temporaryPassword)).status).toBe(200);
    const archived = await c.post(`/students/${id}/archive`);
    expect(archived.body.status).toBe('archived');
    expect(archived.body.archivedAt).toBeTruthy();
    expect((await student.get('/api/v1/auth/me')).status).toBe(401);
    expect((await c.agent.get('/api/v1/students')).body.total).toBe(0);
    expect((await c.agent.get('/api/v1/students?status=archived')).body.total).toBe(1);
    expect((await c.agent.get(`/api/v1/students/${id}/notes`)).body.items[0].text).toBe(
      'سابقه محفوظ',
    );
    expect(await User.exists({ _id: id })).toBeTruthy();
    expect(await StudentProfile.exists({ userId: id })).toBeTruthy();
    expect(await PrivateFile.exists({ _id: file._id })).toBeTruthy();
    for (const action of ['activate', 'deactivate', 'reset-password', 'archive'])
      expect((await c.post(`/students/${id}/${action}`)).status).toBe(409);
    expect((await c.post(`/students/${id}/notes`, { text: 'یادداشت تازه' })).status).toBe(409);
    expect(
      (await c.patch(`/students/${id}`, { revision: archived.body.revision, name: 'نام تازه' }))
        .status,
    ).toBe(409);
  });
  it('attaches only avatars owned by the student and supports removal', async () => {
    const c = await coach(),
      result = await c.create(),
      id = result.body.student.id;
    const own = await PrivateFile.create({
      ownerStudentId: id,
      uploadedBy: id,
      kind: 'avatar',
      key: 'avatar/own.webp',
      mime: 'image/webp',
      size: 10,
    });
    const wrongKind = await PrivateFile.create({
      ownerStudentId: id,
      uploadedBy: id,
      kind: 'receipt',
      key: 'receipt/own.pdf',
      mime: 'application/pdf',
      size: 10,
    });
    const foreign = await PrivateFile.create({
      ownerStudentId: c.auth.body.user.id,
      uploadedBy: id,
      kind: 'avatar',
      key: 'avatar/foreign.webp',
      mime: 'image/webp',
      size: 10,
    });
    for (const file of [foreign, wrongKind])
      expect(
        (await c.patch(`/students/${id}`, { revision: 0, avatarFileId: String(file._id) })).status,
      ).toBe(404);
    expect(
      (await c.patch(`/students/${id}`, { revision: 0, avatarFileId: String(own._id) })).body
        .avatarFileId,
    ).toBe(String(own._id));
    expect(
      (await c.patch(`/students/${id}`, { revision: 1, avatarFileId: null })).body.avatarFileId,
    ).toBeNull();
  });
  it('paginates notes and rejects empty/oversized text without exposing internal author IDs', async () => {
    const c = await coach(),
      result = await c.create(),
      id = result.body.student.id;
    for (const text of [' ', 'x'.repeat(5001)])
      expect((await c.post(`/students/${id}/notes`, { text })).status).toBe(422);
    await CoachNote.insertMany(
      Array.from({ length: 21 }, (_, i) => ({
        studentId: id,
        text: `یادداشت ${i}`,
        authorId: c.auth.body.user.id,
        authorName: 'مربی',
      })),
    );
    const first = await c.agent.get(`/api/v1/students/${id}/notes`),
      second = await c.agent.get(`/api/v1/students/${id}/notes?page=2`);
    expect(first.body.items).toHaveLength(20);
    expect(second.body.items).toHaveLength(1);
    expect(first.body.pages).toBe(2);
    expect(first.body.items.map((n: { id: string }) => n.id)).not.toContain(
      second.body.items[0].id,
    );
    expect(JSON.stringify(first.body)).not.toContain('authorId');
  });
});

describe('training phase 4', () => {
  async function fixture() {
    const coach = await user('coach');
    const student = await user('student', { mobile: '09123456780' });
    const agent = request.agent(app),
      auth = await login(agent);
    const post = (path: string, body: object) =>
      agent
        .post(`/api/v1${path}`)
        .set('Origin', origin)
        .set('X-ZFR-CSRF', auth.body.csrfToken)
        .send(body);
    const patch = (path: string, body: object) =>
      agent
        .patch(`/api/v1${path}`)
        .set('Origin', origin)
        .set('X-ZFR-CSRF', auth.body.csrfToken)
        .send(body);
    const ex = await post('/exercises', { nameFa: 'اسکوات', primaryMuscle: 'پا' });
    expect(ex.status).toBe(201);
    const body = {
      studentId: String(student._id),
      title: 'برنامه آزمایشی',
      goal: 'قدرت',
      startDate: '2026-01-01',
      endDate: '2027-12-31',
      days: [
        {
          id: 'day1',
          title: 'روز اول',
          date: '2026-12-27',
          isRest: false,
          note: '',
          items: [
            {
              id: 'item1',
              exerciseId: ex.body.id,
              nameSnapshot: 'اسکوات',
              sets: 3,
              reps: '12',
              weight: '',
              restSec: 60,
              tempo: '',
              note: '',
              mediaIds: [],
            },
          ],
        },
      ],
    };
    const p = await post('/programs', body);
    expect(p.status).toBe(201);
    return { coach, student, agent, post, patch, body, program: p.body, exercise: ex.body };
  }
  async function publish(f: Awaited<ReturnType<typeof fixture>>, revision: number) {
    const ready = await f.post(`/programs/${f.program.id}/ready`, { revision });
    expect(ready.status).toBe(200);
    const published = await f.post(`/programs/${f.program.id}/publish`, {
      revision: ready.body.revision,
    });
    expect(published.status).toBe(200);
    return published.body;
  }

  it('pauses the running workout, keeps existing grants and delays new programs until return', async () => {
    const f = await fixture(),
      studentId = f.student._id,
      today = tehranDate();
    await BillingPeriod.create({ studentId, startDate: today, endDate: addDays(today, 30) });
    const { version } = await publish(f, 0);
    const s = request.agent(app),
      auth = await login(s, f.student.mobile);
    const headers = { Origin: origin, 'X-ZFR-CSRF': auth.body.csrfToken },
      path = '/api/v1/me/workouts';
    const key = { versionId: version.id, dayId: 'day1' };
    const open = await s.post(path).set(headers).send(key).expect(201);
    const progress = open.body.progress;
    progress.sets[0][0] = { kg: '18', reps: '12', done: true };
    await s
      .put(path + '/' + open.body.id)
      .set(headers)
      .send({ revision: 0, action: 'save', progress })
      .expect(200);
    await f
      .post('/students/' + studentId + '/freezes', { resumeDate: addDays(today, 5), reason: 'سفر' })
      .expect(204);
    await s.get('/api/v1/me/versions/' + version.id).expect(200);
    await s.post(path).set(headers).send(key).expect(403);
    const current = await s
      .get(path + '/current')
      .query(key)
      .expect(200);
    expect(current.body).toMatchObject({
      available: false,
      resumeDate: addDays(today, 5),
      open: { running: false, revision: 2, progress },
    });
    await s
      .put(path + '/' + open.body.id)
      .set(headers)
      .send({ revision: 2, action: 'resume', progress })
      .expect(403);
    expect((await s.get('/api/v1/me/dashboard')).body.resume).toBeNull();
    const draft = await f.post('/programs', { ...f.body, title: 'برنامه تازه' }).expect(201);
    const next = await publish({ ...f, program: draft.body }, 0);
    await s.get('/api/v1/me/versions/' + next.version.id).expect(404);
    const hold = await MembershipFreeze.findOne({ studentId, open: true }).orFail();
    await s
      .put('/api/v1/me/freezes')
      .set(headers)
      .send({ action: 'resume', id: String(hold._id) })
      .expect(204);
    await s.get('/api/v1/me/versions/' + next.version.id).expect(200);
    expect((await s.get(path + '/current').query(key)).body).toMatchObject({
      available: true,
      open: { running: false, progress },
    });
    await s
      .put(path + '/' + open.body.id)
      .set(headers)
      .send({ revision: 2, action: 'resume', progress })
      .expect(200);
  });
  it('records sets once, resumes with a frozen clock and shares only finished reports with the coach', async () => {
    const f = await fixture(),
      studentId = f.student._id;
    const period = await BillingPeriod.create({
      studentId,
      startDate: tehranDate(),
      endDate: addDays(tehranDate(), 30),
    });
    const { version } = await publish(f, 0);
    const s = request.agent(app),
      other = request.agent(app),
      auth = await login(s, f.student.mobile);
    const foreign = await user('student', { mobile: '09123456990' }),
      otherLogin = await login(other, foreign.mobile);
    const endpoint = '/api/v1/me/workouts',
      key = { versionId: version.id, dayId: 'day1' };
    const headers = { Origin: origin, 'X-ZFR-CSRF': auth.body.csrfToken };
    const start = () => s.post(endpoint).set(headers).send(key);
    await s.post(endpoint).set('Origin', origin).send(key).expect(403);
    await other
      .get(endpoint + '/current')
      .query(key)
      .expect(404);
    await s
      .post(endpoint)
      .set(headers)
      .send({ ...key, dayId: 'missing' })
      .expect(404);
    const [a, b] = await Promise.all([start(), start()]);
    expect(a.status).toBe(201);
    expect(a.body.id).toBe(b.body.id);
    const path = endpoint + '/' + a.body.id,
      progress = a.body.progress;
    const edit = (revision: number, action: string, patch: object = {}) =>
      s
        .put(path)
        .set(headers)
        .send({ revision, action, progress: { ...progress, ...patch } });
    await edit(0, 'finish').expect(422);
    await edit(0, 'save', { sets: [] }).expect(422);
    await edit(0, 'save', { timer: { kind: 'rest', index: 0, startMs: 500000 } }).expect(422);
    await edit(0, 'save', { effort: 11 }).expect(422);
    await edit(0, 'save', { sets: [[{ done: true, reps: '-1', kg: 'abc' }]] }).expect(422);
    await other
      .put(path)
      .set({ Origin: origin, 'X-ZFR-CSRF': otherLogin.body.csrfToken })
      .send({ revision: 0, action: 'save', progress })
      .expect(404);
    progress.sets[0][0] = { done: true, reps: '۱۲', kg: '۴۲٫۵' };
    progress.note = 'تمرین بسیار خوب';
    progress.effort = 8;
    const paused = await edit(0, 'pause').expect(200);
    expect(paused.body.progress.sets[0][0]).toMatchObject({ reps: '12', kg: '42.5' });
    await edit(0, 'resume').expect(409);
    await edit(1, 'finish').expect(409);
    const state = await s
      .get(endpoint + '/current')
      .query(key)
      .expect(200);
    expect(state.body.open).toMatchObject({
      running: false,
      elapsedMs: paused.body.elapsedMs,
      revision: 1,
    });
    expect((await s.get('/api/v1/me/dashboard')).body.resume).toMatchObject({
      ...key,
      running: false,
    });
    const reports = '/api/v1/students/' + studentId + '/workouts';
    expect((await f.agent.get(reports)).body.total).toBe(0);
    const mine = '/api/v1/me/progress/records';
    expect((await s.get(mine).expect(200)).body.sessions).toBe(0);
    await edit(1, 'resume').expect(200);
    const finishes = await Promise.all([edit(2, 'finish'), edit(2, 'finish')]);
    expect(finishes.map((x) => x.status).sort()).toEqual([200, 409]);
    await edit(3, 'save').expect(409);
    const pr = (await s.get(mine).expect(200)).body;
    expect(pr).toMatchObject({
      sessions: 1,
      sets: 1,
      records: [{ weight: { value: 42.5 }, count: { value: 12 } }],
    });
    expect(
      (await f.agent.get('/api/v1/students/' + studentId + '/progress/records').expect(200)).body,
    ).toEqual(pr);
    expect((await other.get(mine).expect(200)).body.records).toEqual([]);
    expect((await s.get('/api/v1/me/dashboard')).body.resume).toBeNull();
    expect(
      (await f.agent.get(reports).query({ q: 'اسکوات' })).body.items[0].progress,
    ).toMatchObject({ note: progress.note, effort: 8 });
    expect((await other.get(endpoint)).body.total).toBe(0);
    expect((await s.get(endpoint)).body.total).toBe(1);
    expect(
      (await f.agent.get('/api/v1/notifications?kind=program')).body.items.filter(
        (x: { type: string }) => x.type === 'workout.completed',
      ),
    ).toHaveLength(1);
    const again = await start().expect(201);
    expect(again.body.id).not.toBe(a.body.id);
    expect((await s.get(endpoint + '/current').query(key)).body.previous.id).toBe(a.body.id);
    await BillingPeriod.updateOne(
      { _id: period._id },
      { $set: { status: 'expired', endDate: addDays(tehranDate(), -1) } },
    );
    await start().expect(403);
    await s
      .put(endpoint + '/' + again.body.id)
      .set(headers)
      .send({ revision: 0, action: 'save', progress })
      .expect(403);
    await s.get('/api/v1/me/versions/' + version.id).expect(200);
    expect((await s.get(endpoint + '/current').query(key)).body.available).toBe(false);
  });
  it('imports verified references once, filters stages and preserves edits and archives', async () => {
    const f = await fixture();
    const rows = exerciseCatalog();
    expect(rows.length).toBeGreaterThanOrEqual(350);
    expect(new Set(rows.map((r) => r.videoUrl)).size).toBe(rows.length);
    for (const row of rows) {
      expect(row.videoUrl).toMatch(
        /^https:\/\/(weighttraining\.guide\/exercises|www\.crossfit\.com\/essentials|www\.physitrack\.com\/exercise-library)\/[a-z0-9-]+\/?$/,
      );
      expect(
        [
          row.primaryMuscle,
          row.equipment,
          row.nameEn,
          row.nameFa,
          row.instructions,
          row.mistakes,
        ].every(Boolean),
      ).toBe(true);
    }
    await f
      .post('/exercises', {
        nameFa: 'پرس سینه هالتر',
        primaryMuscle: 'سینه',
        instructions: 'راهنمای مربی',
      })
      .expect(201);
    expect((await seedExercises()).added).toBe(rows.length - 1);
    const list = (q: object) => f.agent.get('/api/v1/exercises').query(q);
    const warm = await list({ purpose: 'warmup' }).expect(200);
    expect(warm.body.total).toBe(rows.filter((r) => r.purpose === 'warmup').length);
    const filtered = await list({
      purpose: 'main',
      equipment: 'دمبل',
      muscle: 'سینه',
      q: 'Dumbbell Bench Press',
    }).expect(200);
    expect(filtered.body.items.some((x: { nameFa: string }) => x.nameFa === 'پرس سینه دمبل')).toBe(
      true,
    );
    const spelling = await list({ muscle: 'زیر بغل', equipment: 'سیمکش' }).expect(200);
    expect(spelling.body.total).toBeGreaterThan(0);
    expect((await list({ q: 'جلو بازو.*' })).body.total).toBe(0);
    await list({ purpose: 'invalid' }).expect(422);
    const [a, b] = warm.body.items;
    await f
      .patch('/exercises/' + a.id, {
        nameFa: 'ویرایش مربی',
        primaryMuscle: a.primaryMuscle,
        revision: 0,
        purpose: 'warmup',
      })
      .expect(200);
    await f.post('/exercises/' + b.id + '/archive', { revision: 0 }).expect(200);
    expect((await seedExercises()).added).toBe(0);
    expect((await ExerciseModel.findById(a.id))?.nameFa).toBe('ویرایش مربی');
    expect((await ExerciseModel.findById(b.id))?.archivedAt).toBeTruthy();
    expect((await ExerciseModel.findOne({ nameFa: 'پرس سینه هالتر' }))?.instructions).toBe(
      'راهنمای مربی',
    );
  });
  it('validates references in both extra stages before saving a draft and before publication', async () => {
    const f = await fixture();
    const movement = f.body.days[0]!.items[0]!;
    for (const key of ['warmup', 'cooldown']) {
      const save = (change: object) =>
        f.post('/programs', {
          ...f.body,
          days: [{ ...f.body.days[0], [key]: [{ ...movement, id: key, ...change }] }],
        });
      expect(
        (await save({ exerciseId: String(new mongoose.Types.ObjectId()) })).status,
      ).toBeGreaterThanOrEqual(400);
      expect(
        (await save({ mediaIds: [String(new mongoose.Types.ObjectId())] })).status,
      ).toBeGreaterThanOrEqual(400);
    }
    const extra = await f
      .post('/exercises', { nameFa: 'کشش آزمایشی', primaryMuscle: 'پا', purpose: 'cooldown' })
      .expect(201);
    const days = [
      { ...f.body.days[0], cooldown: [{ ...movement, id: 'cool', exerciseId: extra.body.id }] },
    ];
    await f.patch('/programs/' + f.program.id, { ...f.body, days, revision: 0 }).expect(200);
    await f.post('/programs/' + f.program.id + '/ready', { revision: 1 }).expect(200);
    await f.post('/exercises/' + extra.body.id + '/archive', { revision: 0 }).expect(200);
    const blocked = await f.post('/programs/' + f.program.id + '/publish', { revision: 2 });
    expect(blocked.status).toBe(422);
    expect(await Version.countDocuments()).toBe(0);
  });
  it('applies literal text, filter and sort constraints before returning training results', async () => {
    const f = await fixture();
    const get = (path: string, query: Record<string, string>) =>
      f.agent.get('/api/v1' + path).query(query);
    expect(
      (
        await f.post('/exercises', {
          nameFa: 'حرکت کششی ۱۲',
          primaryMuscle: 'سرشانه',
          difficulty: 'advanced',
        })
      ).status,
    ).toBe(201);
    expect(
      (await get('/exercises', { q: 'كششي 12', difficulty: 'advanced', muscle: 'شانه' })).body
        .total,
    ).toBe(1);
    expect((await get('/exercises', { q: 'حرکت', difficulty: 'beginner' })).body.total).toBe(0);
    expect((await get('/exercises', { sort: 'oldest' })).body.items[0].id).toBe(f.exercise.id);
    expect(
      (await get('/programs', { q: 'قدرت', state: 'draft', sort: 'name' })).body.items[0].id,
    ).toBe(f.program.id);
    expect((await get('/programs', { q: '.*' })).body.total).toBe(0);
    expect((await get('/programs', { state: 'published' })).body.total).toBe(0);
    const range = { from: '2026-12-01', to: '2026-12-31', q: 'روز اول', sort: 'oldest' };
    expect((await get('/calendar', { ...range, kind: 'training' })).body.items).toHaveLength(1);
    expect((await get('/calendar', { ...range, kind: 'rest' })).body.items).toHaveLength(0);
    for (const [path, key] of [
      ['/programs', 'state'],
      ['/programs', 'sort'],
      ['/templates', 'page'],
      ['/notifications', 'kind'],
      ['/exercises', 'difficulty'],
    ] as const)
      expect((await get(path, { [key]: 'invalid' })).status).toBe(422);
  });
  it('validates WOD movements and saves mixed blocks into immutable versions and independent copies', async () => {
    const f = await fixture();
    const blocks = [
      { format: 'amrap', durationSec: 600 },
      { format: 'emom', durationSec: 600, intervalSec: 60 },
      { format: 'tabata', rounds: 8, workSec: 20, restSec: 10 },
    ].map((format, index) => ({
      ...format,
      id: `wod${index}`,
      title: 'بخش ترکیبی',
      note: '',
      items: [{ ...f.body.days[0]!.items[0], id: `move${index}` }],
    }));
    const body = { ...f.body, days: [{ ...f.body.days[0], items: [], blocks }] };
    expect((await f.patch(`/programs/${f.program.id}`, { ...body, revision: 0 })).status).toBe(200);
    const result = await publish(f, 1);
    expect(result.version.snapshot.days[0].blocks).toEqual(blocks);
    const copy = await f.post(`/programs/${f.program.id}/copy`, {
      studentId: String(f.student._id),
    });
    expect(copy.status).toBe(201);
    expect(copy.body.days[0].blocks[0].id).not.toBe('wod0');
    expect(copy.body.days[0].blocks[0].items[0].id).not.toBe('move0');
    const invalid = {
      ...body,
      days: [
        {
          ...body.days[0],
          blocks: [
            {
              ...blocks[0],
              items: [
                { ...blocks[0]!.items[0], exerciseId: String(new mongoose.Types.ObjectId()) },
              ],
            },
          ],
        },
      ],
    };
    expect((await f.post('/programs', invalid)).status).toBe(422);
    const empty = await f.post('/programs', {
      ...body,
      days: [{ ...body.days[0], blocks: [{ ...blocks[0], items: [] }] }],
    });
    expect(empty.status).toBe(201);
    expect((await f.post(`/programs/${empty.body.id}/ready`, { revision: 0 })).status).toBe(422);
    expect((await Version.findById(result.version.id))!.snapshot.days[0].blocks).toEqual(blocks);
  });
  it('rejects missing bodies, mass assignment, injected queries and cross-origin training writes', async () => {
    const f = await fixture();
    const token = (await f.agent.get('/api/v1/auth/me')).body.csrfToken;
    expect(
      (
        await f.agent
          .patch(`/api/v1/programs/${f.program.id}`)
          .set('Origin', origin)
          .set('X-ZFR-CSRF', token)
      ).status,
    ).toBe(422);
    expect(
      (
        await f.patch(`/programs/${f.program.id}`, {
          ...f.body,
          revision: 0,
          state: 'published',
          currentVersionId: String(new mongoose.Types.ObjectId()),
        })
      ).status,
    ).toBe(422);
    expect((await f.agent.get('/api/v1/exercises?q[$ne]=')).status).toBe(422);
    expect((await f.agent.get('/api/v1/exercises?q=.*')).body.total).toBe(0);
    expect((await f.agent.get('/api/v1/programs/not-an-id')).status).toBe(404);
    expect(
      (
        await f.agent
          .post('/api/v1/exercises')
          .set('Origin', 'https://foreign.example')
          .set('X-ZFR-CSRF', token)
          .send({ nameFa: 'نام حرکت', primaryMuscle: 'پا' })
      ).status,
    ).toBe(403);
    expect(
      (
        await f.agent
          .post('/api/v1/exercises')
          .set('Origin', origin)
          .send({ nameFa: 'نام حرکت', primaryMuscle: 'پا' })
      ).status,
    ).toBe(403);
    expect((await f.agent.get(`/api/v1/programs/${f.program.id}`)).body.state).toBe('draft');
  });
  it('grants WOD media only to the student with access to that immutable version', async () => {
    const f = await fixture();
    const file = await PrivateFile.create({
      key: 'media/wod.jpg',
      kind: 'media',
      mime: 'image/jpeg',
      size: 10,
      uploadedBy: f.coach._id,
    });
    const body = {
      ...f.body,
      days: [
        {
          ...f.body.days[0],
          items: [],
          blocks: [
            {
              id: 'wod',
              title: 'WOD',
              format: 'amrap',
              durationSec: 600,
              note: '',
              items: [{ ...f.body.days[0]!.items[0], mediaIds: [String(file._id)] }],
            },
          ],
        },
      ],
    };
    expect((await f.patch(`/programs/${f.program.id}`, { ...body, revision: 0 })).status).toBe(200);
    const own = request.agent(app);
    await login(own, '09123456780');
    expect((await own.get(`/api/v1/files/${file._id}/url`)).status).toBe(404);
    const result = await publish(f, 1);
    await AccessGrant.create({
      studentId: f.student._id,
      versionId: result.version.id,
      billingPeriodId: new mongoose.Types.ObjectId(),
    });
    expect((await own.get(`/api/v1/files/${file._id}/url`)).status).toBe(200);
    await user('student', { mobile: '09123456781' });
    const other = request.agent(app);
    await login(other, '09123456781');
    expect((await other.get(`/api/v1/files/${file._id}/url`)).status).toBe(404);
  });
  it('freezes PDF branding before the worker renders the version and never exposes it to the client', async () => {
    const f = await fixture();
    const csrf = (await f.agent.get('/api/v1/auth/me')).body.csrfToken;
    const initial = (await f.agent.get('/api/v1/settings/studio')).body;
    const save = (value: object) =>
      f.agent
        .put('/api/v1/settings/studio')
        .set('Origin', origin)
        .set('X-ZFR-CSRF', csrf)
        .send(value)
        .expect(200);
    const custom = (await save({ ...initial, pdfTheme: 'ocean', pdfFooter: 'متن نسخه اول' })).body;
    const { version } = await publish(f, 0);
    expect(version.pdfStyle).toBeUndefined();
    await save({ ...custom, pdfTheme: 'mono', pdfFooter: 'متن نسخه بعدی' });
    await generateVersionPdf(version.id, storage, async (data) => {
      expect(data.style).toEqual({ pdfTheme: 'ocean', pdfFooter: 'متن نسخه اول', logo: null });
      return Buffer.from('%PDF-1.7 stored');
    });
  });
  it('publishes atomically, preserves v1 and its PDF when bank and draft change', async () => {
    const f = await fixture();
    const v1 = await publish(f, 0);
    expect(await Outbox.countDocuments()).toBe(2);
    expect(await Version.countDocuments()).toBe(1);
    await generateVersionPdf(v1.version.id, storage, async () => Buffer.from('%PDF-1.7 first'));
    await generateVersionPdf(v1.version.id, storage, async () => {
      throw new Error('Already-ready PDF must not render again');
    });
    const first = (await Version.findById(v1.version.id))!;
    const firstKey = (await PrivateFile.findById(first.pdfFileId))!.key;
    const {
      id: _id,
      revision,
      archivedAt: _a,
      createdAt: _c,
      updatedAt: _u,
      searchName: _s,
      ...exercise
    } = f.exercise;
    void _id;
    void _a;
    void _c;
    void _u;
    void _s;
    expect(
      (await f.patch(`/exercises/${f.exercise.id}`, { ...exercise, revision, nameFa: 'نام تازه' }))
        .status,
    ).toBe(200);
    const changed = await f.patch(`/programs/${f.program.id}`, {
      ...f.body,
      title: 'برنامه دوم',
      revision: v1.program.revision,
    });
    expect(changed.status).toBe(200);
    const v2 = await publish(f, changed.body.revision);
    await generateVersionPdf(v2.version.id, storage, async () => Buffer.from('%PDF-1.7 second'));
    expect((await Version.findById(first._id))!.snapshot.days[0].items[0].nameSnapshot).toBe(
      'اسکوات',
    );
    expect((await Version.findById(first._id))!.pdfFileId).toEqual(first.pdfFileId);
    expect(objects.get(firstKey)!.toString()).toBe('%PDF-1.7 first');
    expect(objects.size).toBe(2);
  });
  it('hides drafts and ungranted publications, rejects IDOR, keeps granted old versions accessible', async () => {
    const f = await fixture(),
      studentAgent = request.agent(app);
    await login(studentAgent, f.student.mobile);
    expect((await studentAgent.get('/api/v1/programs')).status).toBe(403);
    expect((await studentAgent.get('/api/v1/me/programs')).body.items).toEqual([]);
    const one = await publish(f, 0);
    expect(await AccessGrant.countDocuments()).toBe(0);
    expect((await studentAgent.get(`/api/v1/me/versions/${one.version.id}`)).status).toBe(404);
    const period = await BillingPeriod.create({
      studentId: f.student._id,
      startDate: '2020-01-01',
      endDate: '2099-12-31',
      status: 'active',
    });
    const changed = await f.patch(`/programs/${f.program.id}`, {
      ...f.body,
      revision: one.program.revision,
    });
    const two = await publish(f, changed.body.revision);
    expect(await AccessGrant.countDocuments({ billingPeriodId: period._id })).toBe(1);
    expect((await studentAgent.get(`/api/v1/me/versions/${two.version.id}`)).status).toBe(200);
    await generateVersionPdf(two.version.id, storage, async () => Buffer.from('%PDF'));
    const v = (await Version.findById(two.version.id))!;
    expect((await studentAgent.get(`/api/v1/files/${v.pdfFileId}/url`)).status).toBe(200);
    const stranger = await user('student', { mobile: '09123456781' }),
      other = request.agent(app);
    await login(other, stranger.mobile);
    expect((await other.get(`/api/v1/me/versions/${two.version.id}`)).status).toBe(404);
    expect((await other.get(`/api/v1/files/${v.pdfFileId}/url`)).status).toBe(404);
    await BillingPeriod.updateOne({ _id: period._id }, { status: 'expired' });
    expect((await studentAgent.get(`/api/v1/me/versions/${two.version.id}`)).status).toBe(200);
  });
  it('keeps the previous PDF after expiry and hides all new content, guides and identifiers', async () => {
    const f = await fixture(),
      me = request.agent(app),
      other = request.agent(app),
      today = tehranDate();
    await login(me, f.student.mobile);
    await user('student', { mobile: '09123456770' });
    await login(other, '09123456770');
    expect((await f.agent.get('/api/v1/me/dashboard')).status).toBe(403);
    const previous = await BillingPeriod.create({
      studentId: f.student._id,
      startDate: addDays(today, -21),
      endDate: today,
      kind: 'free',
    });
    const edit = await f.patch('/programs/' + f.program.id, {
      ...f.body,
      revision: 0,
      startDate: today,
      endDate: addDays(today, 30),
      days: [{ ...f.body.days[0], date: today }],
    });
    const v1 = await publish(f, edit.body.revision);
    await generateVersionPdf(v1.version.id, storage, async () => Buffer.from('%PDF-1.7 old'));
    const file = (await Version.findById(v1.version.id))!.pdfFileId;
    const home = (await me.get('/api/v1/me/dashboard')).body;
    expect(home.membership).toMatchObject({
      status: 'expiring',
      kind: 'free',
      remaining: 1,
      total: 22,
    });
    expect(home.active).toMatchObject({ id: v1.version.id, day: { count: 1, title: 'روز اول' } });
    expect(home.offlineUntil).toBeGreaterThan(Date.now());
    expect(
      (await me.get('/api/v1/me/versions/' + v1.version.id)).body.guides[f.exercise.id]
        .primaryMuscle,
    ).toBe('پا');
    expect((await other.get('/api/v1/me/dashboard')).body).toMatchObject({
      active: null,
      locked: false,
      notices: [],
    });
    await BillingPeriod.updateOne(
      { _id: previous._id },
      { endDate: addDays(today, -1), status: 'expired' },
    );
    const changed = await f.patch('/programs/' + f.program.id, {
      ...f.body,
      revision: v1.program.revision,
      title: 'عنوان خصوصی',
      startDate: today,
      endDate: addDays(today, 31),
      days: [{ ...f.body.days[0], date: today }],
    });
    const v2 = await publish(f, changed.body.revision);
    await generateVersionPdf(v2.version.id, storage, async () => Buffer.from('%PDF-1.7 new'));
    const newFile = (await Version.findById(v2.version.id))!.pdfFileId;
    const locked = await me.get('/api/v1/me/dashboard');
    expect(locked.body).toMatchObject({
      membership: { status: 'expired', remaining: 0 },
      active: null,
      locked: true,
      offlineUntil: 0,
    });
    expect(locked.text).not.toContain('عنوان خصوصی');
    expect(locked.text).not.toContain(v2.version.id);
    expect(
      (await me.get('/api/v1/me/programs')).body.items.map((v: { id: string }) => v.id),
    ).toEqual([v1.version.id]);
    expect((await me.get('/api/v1/me/versions/' + v2.version.id)).status).toBe(404);
    expect((await me.get('/api/v1/files/' + newFile + '/url')).status).toBe(404);
    expect((await other.get('/api/v1/files/' + file + '/url')).status).toBe(404);
    expect((await me.get('/api/v1/files/' + file + '/url')).status).toBe(200);
    expect(
      await DownloadLog.countDocuments({ actorId: f.student._id, fileId: file, kind: 'signed' }),
    ).toBe(1);
    expect(await DownloadLog.countDocuments()).toBe(1);
  });
  it('selects a dated rest day ahead of newer undated workouts without exposing workouts in list responses', async () => {
    const f = await fixture(),
      me = request.agent(app),
      today = tehranDate();
    await login(me, f.student.mobile);
    const studentId = f.student._id;
    const period = await BillingPeriod.create({
      studentId,
      startDate: addDays(today, -1),
      endDate: addDays(today, 5),
    });
    const create = async (scheduled: boolean) => {
      const v = await Version.create({
        studentId,
        assignmentId: new mongoose.Types.ObjectId(),
        number: 1,
        snapshot: {
          ...f.body,
          startDate: today,
          endDate: addDays(today, 5),
          days: scheduled
            ? [{ id: 'rest', date: today, title: 'استراحت', isRest: true, items: [], blocks: [] }]
            : [{ ...f.body.days[0], date: null }],
        },
      });
      await AccessGrant.create({ versionId: v._id, studentId, billingPeriodId: period._id });
      return String(v._id);
    };
    const rest = await create(true);
    await create(false);
    expect((await me.get('/api/v1/me/dashboard')).body).toMatchObject({
      membership: { status: 'active' },
      active: { id: rest, day: { count: 0, isRest: true } },
    });
    const result = await me.get('/api/v1/me/programs');
    expect(result.body.total).toBe(2);
    expect(result.body.items[0].snapshot.days).toBeUndefined();
  });
  it('rejects stale edits and double publication without duplicate outbox events', async () => {
    const f = await fixture();
    const ready = await f.post(`/programs/${f.program.id}/ready`, { revision: 0 });
    const results = await Promise.all([
      f.post(`/programs/${f.program.id}/publish`, { revision: ready.body.revision }),
      f.post(`/programs/${f.program.id}/publish`, { revision: ready.body.revision }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await Version.countDocuments()).toBe(1);
    expect(await Outbox.countDocuments()).toBe(2);
    expect((await f.patch(`/programs/${f.program.id}`, { ...f.body, revision: 0 })).status).toBe(
      409,
    );
  });
  it('validates rest days, dates, duplicate IDs and archived students', async () => {
    const f = await fixture();
    expect((await f.post('/programs', { ...f.body, endDate: '2025-01-01' })).status).toBe(422);
    expect(
      (await f.post('/programs', { ...f.body, days: [{ ...f.body.days[0], isRest: true }] }))
        .status,
    ).toBe(422);
    expect(
      (await f.post('/programs', { ...f.body, days: [f.body.days[0], f.body.days[0]] })).status,
    ).toBe(422);
    await User.updateOne({ _id: f.student._id }, { status: 'archived', archivedAt: new Date() });
    expect((await f.post(`/programs/${f.program.id}/ready`, { revision: 0 })).status).toBe(404);
  });
  it('copies templates and programs with independent IDs and exposes bounded calendar entries', async () => {
    const f = await fixture();
    const t = await f.post('/templates', { title: 'الگوی قدرت', days: f.body.days });
    expect(t.status).toBe(201);
    const copy = await f.post(`/templates/${t.body.id}/apply`, {
      studentId: String(f.student._id),
      startDate: '2027-01-01',
      endDate: '2027-02-01',
    });
    expect(copy.status).toBe(201);
    expect(copy.body.days[0].id).not.toBe(f.body.days[0]!.id);
    expect(copy.body.days[0].date).toBeNull();
    const cloned = await f.post(`/programs/${f.program.id}/copy`, {
      studentId: String(f.student._id),
    });
    expect(cloned.status).toBe(201);
    expect(cloned.body.days[0].items[0].id).not.toBe('item1');
    expect(
      (await f.agent.get('/api/v1/calendar?from=2026-12-01&to=2026-12-31')).body.items,
    ).toHaveLength(2);
    expect((await f.agent.get('/api/v1/calendar?from=2026-01-01&to=2027-01-01')).status).toBe(422);
  });
  it('processes a local publication without queuing an SMS or push for a future worker', async () => {
    const f = await fixture();
    await BillingPeriod.create({
      studentId: f.student._id,
      startDate: '2020-01-01',
      endDate: '2099-01-01',
    });
    const { version } = await publish(f, 0);
    await generateVersionPdf(version.id, storage, async () => Buffer.from('%PDF-1.7'));
    const tasks = localTasks(storage);
    for (let i = 0; i < 2; i++) {
      tasks.start();
      await tasks.stop();
    }
    expect(
      await Notification.countDocuments({ userId: f.student._id, type: 'program.published' }),
    ).toBe(1);
    expect(await Outbox.countDocuments({ status: 'sent' })).toBe(2);
    expect(await Outbox.countDocuments({ status: 'pending' })).toBe(0);
    expect(await Delivery.countDocuments()).toBe(0);
    expect(sent).toHaveLength(0);
  });
  it('dispatches in-app publication independently, deduplicates messages and records failed PDF', async () => {
    const f = await fixture();
    await BillingPeriod.create({
      studentId: f.student._id,
      startDate: '2020-01-01',
      endDate: '2099-01-01',
      status: 'active',
    });
    const result = await publish(f, 0),
      jobs = trainingJobs(storage);
    await jobs.handle('training.published', { versionId: result.version.id });
    await jobs.handle('training.published', { versionId: result.version.id });
    expect(await Notification.countDocuments({ userId: f.student._id })).toBe(1);
    expect(await Outbox.countDocuments({ event: 'sms.notification' })).toBe(1);
    expect(await Delivery.countDocuments()).toBe(1);
    await jobs.failed('pdf.generate', { versionId: result.version.id });
    await jobs.failed('pdf.generate', { versionId: result.version.id });
    expect((await Version.findById(result.version.id))!.pdfStatus).toBe('failed');
    expect(await Notification.countDocuments({ userId: f.coach._id })).toBe(1);
    expect((await f.post(`/versions/${result.version.id}/pdf/retry`, {})).status).toBe(202);
    expect((await f.post(`/versions/${result.version.id}/pdf/retry`, {})).status).toBe(409);
  });
  it('requires an authenticated grant again for local PDF content', async () => {
    const f = await fixture();
    await BillingPeriod.create({
      studentId: f.student._id,
      startDate: '2020-01-01',
      endDate: '2099-12-31',
      status: 'active',
    });
    const published = await publish(f, 0);
    await generateVersionPdf(published.version.id, storage, async () =>
      Buffer.from('%PDF-1.7 private'),
    );
    const version = (await Version.findById(published.version.id))!;
    const localApp = createApp(
      loadConfig({ NODE_ENV: 'test', MONGODB_URI: replica.getUri('zfr_test'), APP_ORIGIN: origin }),
      {
        sms,
        storage: {
          ...storage,
          async read(key) {
            return objects.get(key)!;
          },
        },
      },
    );
    const a = request.agent(localApp);
    await login(a, f.student.mobile);
    const url = (await a.get(`/api/v1/files/${version.pdfFileId}/url`)).body.url;
    expect(url).toBe(`/api/v1/files/${version.pdfFileId}/content`);
    expect((await request(localApp).get(url)).status).toBe(401);
    const content = await a.get(url);
    expect(content.status).toBe(200);
    expect(content.headers['content-type']).toContain('application/pdf');
    expect(content.headers['content-disposition']).toContain('.pdf');
    expect(content.headers['cache-control']).toBe('no-store');
    expect(
      await DownloadLog.countDocuments({
        kind: 'content',
        actorId: f.student._id,
        versionId: version._id,
      }),
    ).toBe(1);
    await AccessGrant.deleteMany({ studentId: f.student._id });
    expect((await a.get(url)).status).toBe(404);
    expect(await DownloadLog.countDocuments()).toBe(1);
  });
  it('runs PDF jobs outside SMS hours and never retries uncertain Limo delivery', async () => {
    const now = new Date('2030-01-01T22:00:00Z');
    await Outbox.create({
      event: 'pdf.generate',
      payload: { versionId: 'test' },
      dedupeKey: 'night-pdf',
      runAt: new Date(0),
    });
    let calls = 0;
    await dispatchNext(sms, now, {
      async handle() {
        calls++;
      },
      async failed() {},
    });
    expect(calls).toBe(1);
    await Outbox.create({
      event: 'sms.notification',
      payload: { mobile: '09123456789', template: 'program', parameters: {} },
      dedupeKey: 'limo',
      runAt: new Date(0),
    });
    const adapter = {
      available: true,
      retrySafe: false,
      async send() {
        calls++;
        throw Error('timeout');
      },
    };
    await dispatchNext(adapter, new Date('2030-01-02T08:00:00Z'));
    await dispatchNext(adapter, new Date('2030-01-02T09:00:00Z'));
    expect(calls).toBe(2);
    expect((await Outbox.findOne({ dedupeKey: 'limo' }))!.status).toBe('failed');
  });
});

describe('provider-managed OTP', () => {
  it('only tells a verified phone owner about missing enrollment and consumes the challenge', async () => {
    const agent = request.agent(app),
      mobile = '09123456781';
    const submit = (path: string, body: object) =>
      agent
        .post('/api/v1/auth/otp/' + path)
        .set('Origin', origin)
        .send({ mobile, ...body });
    await submit('request', { purpose: 'login' }).expect(202);
    const code = sent[0]!.parameters.code;
    await submit('verify', { purpose: 'login', code: '00000' }).expect(422);
    await submit('verify', { code, newPassword: 'not-an-account-4356' }).expect(422);
    const result = await submit('verify', { purpose: 'login', code }).expect(403);
    expect(result.body.error.code).toBe('NOT_ENROLLED');
    expect(result.headers['set-cookie']).toBeUndefined();
    await submit('verify', { purpose: 'login', code }).expect(422);
    expect(await User.countDocuments()).toBe(0);
    expect(await Session.countDocuments()).toBe(0);
    expect(await Otp.countDocuments()).toBe(0);
  });
  it('supports login, binds purpose, consumes the local challenge and blocks replay', async () => {
    await user();
    let checks = 0;
    const limoApp = createApp(
      loadConfig({ NODE_ENV: 'test', MONGODB_URI: replica.getUri('zfr_test'), APP_ORIGIN: origin }),
      {
        storage,
        sms: {
          available: true,
          async requestCode() {},
          async verifyCode(_mobile, code) {
            checks++;
            return code === '123456';
          },
          async send() {},
        },
      },
    );
    const a = request.agent(limoApp);
    expect(
      (
        await a
          .post('/api/v1/auth/otp/verify')
          .set('Origin', origin)
          .send({ mobile: '09123456789', code: '123456', purpose: 'login' })
      ).status,
    ).toBe(422);
    expect(checks).toBe(0);
    await a
      .post('/api/v1/auth/otp/request')
      .set('Origin', origin)
      .send({ mobile: '09123456789', purpose: 'login' });
    expect(
      (
        await a
          .post('/api/v1/auth/otp/verify')
          .set('Origin', origin)
          .send({ mobile: '09123456789', code: '123456', newPassword: 'password-new-123' })
      ).status,
    ).toBe(422);
    expect(checks).toBe(0);
    expect(
      (
        await a
          .post('/api/v1/auth/otp/verify')
          .set('Origin', origin)
          .send({ mobile: '09123456789', code: '۱۲۳۴۵۶', purpose: 'login' })
      ).status,
    ).toBe(200);
    expect((await a.get('/api/v1/auth/me')).status).toBe(200);
    expect(
      (
        await a
          .post('/api/v1/auth/otp/verify')
          .set('Origin', origin)
          .send({ mobile: '09123456789', code: '123456', purpose: 'login' })
      ).status,
    ).toBe(422);
    expect(checks).toBe(1);
  });
});

describe('defensive request boundaries', () => {
  it('rejects operator injection and oversized JSON with sanitized responses', async () => {
    await user('coach');
    const injection = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', origin)
      .send({ mobile: { $ne: null }, password: { $ne: null } });
    expect(injection.status).toBe(422);
    expect(await Session.countDocuments()).toBe(0);
    const oversized = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', origin)
      .send({ mobile: '09123456789', password: 'x'.repeat(530000) });
    expect(oversized.status).toBe(413);
    expect(oversized.body.error.code).toBe('TOO_LARGE');
    expect(JSON.stringify(oversized.body)).not.toContain('stack');
    expect(oversized.headers['x-robots-tag']).toContain('noindex');
    expect(oversized.headers['cache-control']).toContain('no-store');
  });
  it('does not trust forged proxy IPs to bypass login throttling', async () => {
    const mobile = '09120000111';
    await user('student', { mobile });
    for (let i = 0; i < 10; i++)
      expect(
        (
          await request(app)
            .post('/api/v1/auth/login')
            .set('Origin', origin)
            .set('X-Forwarded-For', `198.51.100.${i + 1}`)
            .send({ mobile, password: 'wrong' })
        ).status,
      ).toBe(401);
    expect(
      (
        await request(app)
          .post('/api/v1/auth/login')
          .set('Origin', origin)
          .set('X-Forwarded-For', '203.0.113.99')
          .send({ mobile, password })
      ).status,
    ).toBe(429);
  });
  it('rejects active document uploads even when a JPEG filename and MIME are supplied', async () => {
    await user('coach');
    const agent = request.agent(app),
      auth = await login(agent);
    for (const payload of [
      '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>',
      '<html><script>alert(1)</script></html>',
    ]) {
      const response = await agent
        .post('/api/v1/files')
        .set('Origin', origin)
        .set('X-ZFR-CSRF', auth.body.csrfToken)
        .field('kind', 'media')
        .attach('file', Buffer.from(payload), { filename: 'image.jpg', contentType: 'image/jpeg' });
      expect(response.status).toBe(422);
    }
    expect(await PrivateFile.countDocuments()).toBe(0);
    expect(objects.size).toBe(0);
  });
});

describe('phase 5 payments and membership', () => {
  async function setup(runtime = app) {
    const coach = await user('coach'),
      student = await user('student', { mobile: '09123456002' });
    await StudentProfile.create({
      userId: student._id,
      name: student.name,
      searchName: student.name,
      type: 'online',
    });
    const id = String(student._id);
    const c = request.agent(runtime),
      s = request.agent(runtime);
    const coachLogin = await login(c),
      studentLogin = await login(s, student.mobile);
    const headers = (auth: typeof coachLogin) => ({
      Origin: origin,
      'X-ZFR-CSRF': auth.body.csrfToken,
    });
    const post = (path: string, body: object = {}) =>
      c
        .post('/api/v1' + path)
        .set(headers(coachLogin))
        .send(body);
    const card = { number: '4111111111111111', bank: 'بانک تست', holder: 'مربی تست' };
    const settings = (revision: number, defaultFee: number) =>
      c.put('/api/v1/settings').set(headers(coachLogin)).send({ revision, defaultFee, card });
    expect((await settings(0, 2000000)).status).toBe(200);
    const info = () => s.get('/api/v1/me/membership');
    const receipt = async (amount = 2000000, override: object = {}) => {
      const file = await PrivateFile.create({
        key: 'receipt/' + crypto.randomUUID(),
        kind: 'receipt',
        ownerStudentId: id,
        uploadedBy: id,
        mime: 'image/webp',
        size: 80,
      });
      return s
        .post('/api/v1/me/payments')
        .set(headers(studentLogin))
        .send({
          amount,
          months: 1,
          expectedFee: 2000000,
          settingsRevision: 1,
          paidAt: tehranDate(),
          receiptFileId: String(file._id),
          trackingNo: '۱۲۳۴',
          ...override,
        });
    };
    return {
      id,
      c,
      s,
      post,
      receipt,
      info,
      settings,
      student,
      coach,
      coachHeaders: headers(coachLogin),
      studentHeaders: headers(studentLogin),
    };
  }
  it('keeps receipt decisions in the panel during preview even with both channels enabled', async () => {
    const preview = createApp(
      loadConfig({ NODE_ENV: 'test', MONGODB_URI: replica.getUri('zfr_test') }),
      { storage, sms, localStatus: localTasks(storage).status },
    );
    const f = await setup(preview);
    await Preference.create({ userId: f.id, sms: true, push: true });
    await Subscription.create({
      userId: f.id,
      sessionId: new mongoose.Types.ObjectId(),
      endpoint: 'https://example.test/preview',
      expiresAt: new Date(Date.now() + 3600000),
      keys: { auth: 'example', p256dh: 'example' },
    });
    const payment = await f.receipt();
    await f.post('/payments/' + payment.body.id + '/approve').expect(200);
    expect(await Notification.countDocuments({ userId: f.id, type: 'payment.approved' })).toBe(1);
    expect(
      await Outbox.countDocuments({ event: { $in: ['sms.notification', 'push.notification'] } }),
    ).toBe(0);
    expect(await Delivery.countDocuments()).toBe(0);
    expect(sent).toHaveLength(0);
  });
  async function freezeFixture() {
    const f = await setup();
    const mine = '/api/v1/me/freezes',
      path = '/api/v1/students/' + f.id + '/freezes',
      today = tehranDate(),
      resumeDate = addDays(today, 7);
    const data = { reason: 'سفر کاری', resumeDate };
    const requestFreeze = () => f.s.post(mine).set(f.studentHeaders).send(data);
    const decide = (action: string, id: string, response?: string) =>
      f.c.put(path).set(f.coachHeaders).send({ action, id, response });
    const studentAction = (action: string, id: string) =>
      f.s.put(mine).set(f.studentHeaders).send({ action, id });
    const addTerm = async () =>
      BillingPeriod.create({
        studentId: f.id,
        startDate: addDays(today, -10),
        endDate: addDays(today, 20),
      });
    return {
      ...f,
      mine,
      path,
      today,
      resumeDate,
      data,
      requestFreeze,
      decide,
      studentAction,
      addTerm,
    };
  }
  it('limits freeze requests to active members and validates dates, ownership and CSRF', async () => {
    const f = await freezeFixture();
    await f.requestFreeze().expect(409);
    await f.addTerm();
    await f.s.post(f.mine).set('Origin', origin).send(f.data).expect(403);
    await f.s.post(f.path).set(f.studentHeaders).send(f.data).expect(403);
    await f.c.post(f.mine).set(f.coachHeaders).send(f.data).expect(403);
    for (const patch of [
      { resumeDate: f.today },
      { resumeDate: addDays(f.today, 366) },
      { reason: ' ' },
      { studentId: f.id },
      { status: 'frozen' },
    ])
      await f.s
        .post(f.mine)
        .set(f.studentHeaders)
        .send({ ...f.data, ...patch })
        .expect(422);
    const writes = await Promise.all([f.requestFreeze(), f.requestFreeze()]);
    expect(writes.map((r) => r.status).sort()).toEqual([204, 409]);
    const id = (await f.info()).body.freezes[0].id;
    await f.studentAction('approve', id).expect(403);
    await f.decide('withdraw', id).expect(403);
    const other = await user('student', { mobile: '09123456004' }),
      agent = request.agent(app),
      auth = await login(agent, other.mobile);
    await agent
      .put(f.mine)
      .set({ Origin: origin, 'X-ZFR-CSRF': auth.body.csrfToken })
      .send({ action: 'withdraw', id })
      .expect(409);
    expect((await f.c.get('/api/v1/reports/dashboard')).body.counts.freezeRequested).toBe(1);
    await f.studentAction('withdraw', id).expect(204);
    await f.decide('approve', id).expect(409);
    await f.requestFreeze().expect(204);
    const again = (await f.info()).body.freezes[0].id;
    await f.decide('reject', again, ' ').expect(422);
    await f.decide('reject', again, 'بازه را اصلاح کنید').expect(204);
    expect((await f.info()).body.freezes[0]).toMatchObject({
      status: 'rejected',
      response: 'بازه را اصلاح کنید',
      days: 0,
    });
    await User.updateOne({ _id: f.id }, { status: 'archived', archivedAt: new Date() });
    await f.post('/students/' + f.id + '/freezes', f.data).expect(404);
  });
  it('credits one freeze once and reverses only unused days for a chain of paid periods', async () => {
    const f = await freezeFixture(),
      term = await f.addTerm();
    const later = await BillingPeriod.create({
      studentId: f.id,
      startDate: addDays(term.endDate, 1),
      endDate: addDays(term.endDate, 31),
    });
    await f.requestFreeze().expect(204);
    const id = (await f.info()).body.freezes[0].id;
    const decisions = await Promise.all([f.decide('approve', id), f.decide('approve', id)]);
    expect(decisions.map((r) => r.status).sort()).toEqual([204, 409]);
    expect((await f.info()).body).toMatchObject({
      status: 'frozen',
      through: addDays(later.endDate, 7),
      canFreeze: false,
    });
    expect((await f.s.get('/api/v1/me/dashboard')).body.membership).toMatchObject({
      status: 'frozen',
      remaining: 52,
      resumeDate: f.resumeDate,
    });
    expect((await f.c.get('/api/v1/reports/students?filter=frozen')).body.total).toBe(1);
    expect((await f.c.get('/api/v1/reports/dashboard')).body.counts).toMatchObject({
      frozen: 1,
      freezeRequested: 0,
      active: 0,
    });
    await f.requestFreeze().expect(409);
    const pay = await f.receipt();
    await f.post('/payments/' + pay.body.id + '/approve').expect(200);
    const renewal = await BillingPeriod.findOne({ paymentId: pay.body.id }).orFail();
    expect(renewal.startDate).toBe(addDays(later.endDate, 8));
    const returns = await Promise.all([f.studentAction('resume', id), f.decide('resume', id)]);
    expect(returns.map((r) => r.status).sort()).toEqual([204, 409]);
    const periods = await BillingPeriod.find({ studentId: f.id }).sort({ startDate: 1 });
    expect(periods.map((p) => [p.startDate, p.endDate])).toEqual([
      [term.startDate, term.endDate],
      [later.startDate, later.endDate],
      [addDays(later.endDate, 1), addDays(renewal.endDate, -7)],
    ]);
    expect((await f.info()).body.freezes[0]).toMatchObject({ days: 0, status: 'resumed' });
    expect(await PaymentModel.countDocuments({ studentId: f.id })).toBe(1);
  });
  it('resumes a due freeze locally without any student or coach page being opened', async () => {
    const f = await freezeFixture();
    await f.addTerm();
    await f.c.post(f.path).set(f.coachHeaders).send(f.data).expect(204);
    const tasks = localTasks(storage);
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(f.resumeDate + 'T00:01:00+03:30'));
      tasks.start();
      await tasks.stop();
      expect(await MembershipFreeze.findOne({ studentId: f.id })).toMatchObject({
        status: 'completed',
        closedOn: f.resumeDate,
        open: false,
        days: 7,
      });
      expect(await Notification.countDocuments({ type: 'membership.resumed' })).toBe(1);
      expect(tasks.status.resumeFailed).toBe(false);
      expect(await Delivery.countDocuments()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
  it('automatically completes once and does not send reminders for the pre-freeze expiry', async () => {
    const f = await freezeFixture();
    await BillingPeriod.create({
      studentId: f.id,
      startDate: addDays(f.today, -10),
      endDate: addDays(f.today, 1),
    });
    const now = new Date(f.today + 'T12:00:00+03:30');
    await scheduleReminders(now);
    expect(await Notification.countDocuments({ type: 'membership.reminder' })).toBe(1);
    await f.post('/students/' + f.id + '/freezes', f.data).expect(204);
    await Outbox.updateMany({}, { $set: { runAt: new Date(0) } });
    await dispatchNext(sms, now);
    expect(sent).toHaveLength(0);
    expect((await Delivery.findOne())?.status).toBe('cancelled');
    await scheduleReminders(new Date(addDays(f.today, 5) + 'T12:00:00+03:30'));
    expect(await Notification.countDocuments({ type: 'membership.reminder' })).toBe(1);
    await Promise.all([finishDueFreezes(f.resumeDate), finishDueFreezes(f.resumeDate)]);
    expect((await f.info()).body.freezes[0]).toMatchObject({
      status: 'completed',
      days: 7,
      closedOn: f.resumeDate,
    });
    expect(await Notification.countDocuments({ type: 'membership.resumed' })).toBe(1);
    await scheduleReminders(new Date(f.resumeDate + 'T12:00:00+03:30'));
    expect(await Notification.countDocuments({ type: 'membership.reminder' })).toBe(2);
  });
  it('counts calendar days from approval in Tehran and credits only the elapsed part on return', async () => {
    const f = await freezeFixture();
    const term = await f.addTerm();
    await f.requestFreeze().expect(204);
    const id = (await f.info()).body.freezes[0].id;
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(addDays(f.today, 1) + 'T00:01:00+03:30'));
      await f.decide('approve', id).expect(204);
      expect((await f.info()).body.through).toBe(addDays(term.endDate, 6));
      vi.setSystemTime(new Date(addDays(f.today, 3) + 'T23:59:00+03:30'));
      await f.studentAction('resume', id).expect(204);
      const after = (await f.info()).body;
      expect(after.through).toBe(addDays(term.endDate, 2));
      expect(after.freezes[0]).toMatchObject({
        status: 'resumed',
        days: 2,
        startedOn: addDays(f.today, 1),
        closedOn: addDays(f.today, 3),
      });
      const balance = async () =>
        (await f.s.get('/api/v1/me/dashboard').expect(200)).body.membership;
      expect(await balance()).toMatchObject({ status: 'active', remaining: 20, total: 31 });
      const secondReturn = addDays(f.today, 5);
      await f.c
        .post(f.path)
        .set(f.coachHeaders)
        .send({ ...f.data, resumeDate: secondReturn })
        .expect(204);
      expect(await balance()).toMatchObject({ status: 'frozen', remaining: 20, total: 31 });
      vi.setSystemTime(new Date(secondReturn + 'T00:01:00+03:30'));
      expect(await balance()).toMatchObject({ status: 'active', remaining: 20, total: 31 });
    } finally {
      vi.useRealTimers();
    }
  });
  it('expires unanswered requests without granting days or affecting a later membership', async () => {
    const f = await freezeFixture(),
      term = await f.addTerm();
    await f.requestFreeze().expect(204);
    await finishDueFreezes(f.resumeDate);
    const info = (await f.info()).body;
    expect(info.through).toBe(term.endDate);
    expect(info.freezes[0].status).toBe('expired');
    await f.decide('approve', info.freezes[0].id).expect(409);
  });
  it('keeps older debts discoverable and never reallocates an unrelated renewal', async () => {
    const f = await setup();
    const id = (await f.receipt(1000000, { paidAt: addDays(tehranDate(), -45) })).body.id;
    await f.post('/payments/' + id + '/partial', { reason: 'قسط قبلی' }).expect(200);
    const fresh = await f.receipt();
    await f.post('/payments/' + fresh.body.id + '/approve').expect(200);
    const report = (await f.c.get('/api/v1/reports/debtors')).body;
    expect(report).toMatchObject({ total: 1, amount: 1000000 });
    expect(report.items[0].href).toBe('/coach/payments?debt=' + id);
    expect((await f.c.get('/api/v1/payments').query({ debt: id })).body.items[0].id).toBe(id);
    expect(
      (await f.c.get('/api/v1/reports/debtors').query({ from: tehranDate(), to: tehranDate() }))
        .body.total,
    ).toBe(0);
    expect((await f.info()).body.debts[0].balance).toBe(1000000);
  });
  it('settles an original shortfall in installments without counting income or granting membership twice', async () => {
    const f = await setup();
    const id = (await f.receipt(800000)).body.id,
      path = '/payments/' + id;
    await f.post(path + '/partial', { reason: 'قسط اول' }).expect(200);
    expect((await f.info()).body.debts[0]).toMatchObject({ id, balance: 1200000, extended: false });
    const manual = (amount: number, expectedBalance = 1200000) =>
      f.post(path + '/settle', {
        requestId: crypto.randomUUID(),
        amount,
        expectedBalance,
        method: 'pos',
        paidAt: tehranDate(),
      });
    await manual(1200010).expect(422);
    await manual(300000).expect(201);
    await manual(300000).expect(409);
    expect((await f.c.get('/api/v1/reports/debtors')).body.amount).toBe(900000);
    expect(await BillingPeriod.countDocuments()).toBe(0);
    expect((await f.settings(1, 4000000)).status).toBe(200);
    const receipt = (amount: number, debtId = id) =>
      f.receipt(amount, { expectedFee: 900000, debtId, settingsRevision: 2 });
    const foreign = await PaymentModel.create({
      studentId: new mongoose.Types.ObjectId(),
      amountDueSnapshot: 1000000,
      amount: 100000,
      months: 1,
      studentName: 'شاگرد دیگر',
      method: 'cash',
      paidAt: tehranDate(),
      status: 'partial',
    });
    expect((await receipt(900000, String(foreign._id))).status).toBe(409);
    expect((await receipt(920000)).status).toBe(422);
    const first = await receipt(900000);
    expect(first.status).toBe(201);
    await manual(900000, 900000).expect(409);
    await f.post('/payments/' + first.body.id + '/partial', { reason: 'ناقص' }).expect(422);
    await f
      .post('/payments/' + first.body.id + '/approve', { discount: 100, reason: 'تخفیف' })
      .expect(422);
    await f.post('/payments/' + first.body.id + '/reject', { reason: 'ناخوانا' }).expect(200);
    expect((await f.info()).body.debts[0].balance).toBe(900000);
    const second = await receipt(900000);
    const confirm = () => f.post('/payments/' + second.body.id + '/approve');
    expect((await Promise.all([confirm(), confirm()])).map((r) => r.status).sort()).toEqual([
      200, 409,
    ]);
    expect((await f.info()).body.debts).toEqual([]);
    expect((await f.c.get('/api/v1/reports/income')).body).toMatchObject({
      amount: 2000000,
      total: 3,
    });
    expect((await f.c.get('/api/v1/reports/debtors')).body).toMatchObject({
      amount: 900000,
      total: 1,
    });
    const parent = await PaymentModel.findById(id);
    expect(parent?.amount).toBe(800000);
    expect(parent?.settledAmount).toBe(1200000);
    expect(String((await BillingPeriod.findOne())?.paymentId)).toBe(id);
    await manual(900000, 900000).expect(409);
    await f
      .post('/students/' + f.id + '/periods', {
        kind: 'exception',
        paymentId: id,
        reason: 'تکراری',
      })
      .expect(404);
    expect(await BillingPeriod.countDocuments()).toBe(1);
  });
  it('preserves the original exception dates and serializes simultaneous cash settlements', async () => {
    const f = await setup();
    const id = (await f.receipt(500000)).body.id;
    await f
      .post('/payments/' + id + '/partial', { reason: 'توافق برای تسویه', exception: true })
      .expect(200);
    const before = (await f.info()).body;
    const pay = () =>
      f.post('/payments/' + id + '/settle', {
        requestId: crypto.randomUUID(),
        amount: 1500000,
        expectedBalance: 1500000,
        method: 'cash',
        paidAt: tehranDate(),
      });
    expect((await Promise.all([pay(), pay()])).map((r) => r.status).sort()).toEqual([201, 409]);
    expect((await f.info()).body).toMatchObject({ through: before.through, debts: [] });
    expect(await BillingPeriod.countDocuments()).toBe(1);
    expect((await f.c.get('/api/v1/reports/debtors')).body.amount).toBe(0);
    expect((await f.c.get('/api/v1/reports/income')).body.amount).toBe(2000000);
    expect((await f.s.get('/api/v1/me/payments')).body.items[0].debtId).toBe(id);
  });
  it('does not open access on receipt or rejection, checks ownership and forbids duplicate pending payments', async () => {
    const f = await setup();
    expect((await f.s.get('/api/v1/payments')).status).toBe(403);
    expect((await f.s.get('/api/v1/settings')).status).toBe(403);
    expect((await f.s.post('/api/v1/me/payments').set('Origin', origin).send({})).status).toBe(403);
    const other = await user('student', { mobile: '09123456005' });
    const foreign = await PrivateFile.create({
      ownerStudentId: other._id,
      uploadedBy: other._id,
      key: 'receipt/other',
      kind: 'receipt',
      mime: 'image/webp',
      size: 120,
    });
    expect((await f.receipt(2000000, { receiptFileId: String(foreign._id) })).status).toBe(404);
    expect((await f.receipt(2000000, { status: 'approved' })).status).toBe(422);
    const [a, b] = await Promise.all([f.receipt(), f.receipt()]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    expect((a.status === 409 ? a : b).body.error.code).toBe('PENDING_EXISTS');
    expect((await f.info()).body).toMatchObject({ pending: true, status: 'none' });
    const path = '/payments/' + (a.status === 201 ? a : b).body.id;
    expect((await f.post(path + '/reject')).status).toBe(422);
    expect((await f.post(path + '/reject', { reason: 'رسید خوانا نیست' })).status).toBe(200);
    expect((await f.post(path + '/approve')).status).toBe(409);
    expect(await BillingPeriod.countDocuments()).toBe(0);
    expect(await AccessGrant.countDocuments()).toBe(0);
    expect((await f.receipt()).status).toBe(201);
    expect((await f.c.get('/api/v1/payments?status=pending')).body.items[0].duplicateTracking).toBe(
      true,
    );
    const outsider = request.agent(app);
    await login(outsider, other.mobile);
    expect((await outsider.get('/api/v1/me/payments')).body.total).toBe(0);
  });
  it('captures the original fee and grants only the current relevant version once under concurrent approval', async () => {
    const f = await setup();
    const assignmentId = new mongoose.Types.ObjectId();
    const make = (number: number, status: string, endDate: string) =>
      Version.create({ assignmentId, studentId: f.id, number, status, snapshot: { endDate } });
    await make(1, 'superseded', '2099-01-01');
    const latest = await make(2, 'published', '2099-01-01');
    await Version.create({
      assignmentId: new mongoose.Types.ObjectId(),
      studentId: f.id,
      number: 1,
      snapshot: { endDate: '2020-01-01' },
    });
    const receipt = await f.receipt();
    expect((await f.settings(1, 3000000)).status).toBe(200);
    const approve = () => f.post('/payments/' + receipt.body.id + '/approve');
    const results = await Promise.all([approve(), approve()]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await PaymentModel.countDocuments({ status: 'approved' })).toBe(1);
    expect((await PaymentModel.findOne())?.amountDueSnapshot).toBe(2000000);
    expect(await BillingPeriod.countDocuments()).toBe(1);
    expect((await BillingPeriod.findOne())?.amountDue).toBe(2000000);
    expect(await AccessGrant.countDocuments()).toBe(1);
    expect((await f.s.get('/api/v1/me/versions/' + latest._id)).status).toBe(200);
    expect(await Delivery.countDocuments()).toBe(1);
    expect(await Outbox.countDocuments({ event: 'sms.notification' })).toBe(1);
    expect(await Audit.countDocuments({ action: 'payment.approved' })).toBe(1);
    expect((await f.receipt()).status).toBe(409);
    const adapter = {
      available: false,
      async send() {
        throw Error('offline');
      },
    };
    await Outbox.updateMany({}, { $set: { runAt: new Date(0) } });
    await dispatchNext(adapter, new Date('2030-01-01T10:00:00Z'));
    expect((await Delivery.findOne())?.status).toBe('pending');
    expect((await f.info()).body.status).toBe('active');
  });
  it('announces a locked program exactly once when renewal grants access after the publication job ran', async () => {
    const f = await setup();
    const version = await Version.create({
      assignmentId: new mongoose.Types.ObjectId(),
      studentId: f.id,
      number: 2,
      snapshot: { startDate: tehranDate(), endDate: addDays(tehranDate(), 14), days: [] },
    });
    const job = () =>
      trainingJobs(storage).handle('training.published', { versionId: String(version._id) });
    const notices = () =>
      Notification.countDocuments({
        userId: f.student._id,
        versionId: version._id,
        type: 'program.published',
      });
    await job();
    expect(await notices()).toBe(0);
    const first = await f.receipt();
    await f
      .post('/payments/' + first.body.id + '/reject', { reason: 'تصویر واضح نیست' })
      .expect(200);
    expect(await notices()).toBe(0);
    const second = await f.receipt();
    await f.post('/payments/' + second.body.id + '/approve').expect(200);
    expect(await notices()).toBe(1);
    await job();
    expect(await notices()).toBe(1);
    expect(await Outbox.countDocuments({ event: 'sms.notification' })).toBe(2);
    expect(await AccessGrant.countDocuments({ versionId: version._id })).toBe(1);
  });
  it('requires reasons and keeps partial payments locked until a single exception is recorded', async () => {
    const f = await setup();
    const p = await f.receipt(500000),
      path = '/payments/' + p.body.id;
    expect((await f.post(path + '/approve')).status).toBe(422);
    expect((await f.post(path + '/approve', { discount: 1500000 })).status).toBe(422);
    expect((await f.post(path + '/partial', { reason: 'مانده واریز نشده' })).status).toBe(200);
    expect((await f.info()).body.status).toBe('none');
    const body = { kind: 'exception', paymentId: p.body.id, reason: 'توافق برای تسویه بعدی' };
    const activate = () => f.post('/students/' + f.id + '/periods', body);
    expect((await activate()).status).toBe(201);
    expect((await activate()).status).toBe(409);
    expect((await f.s.get('/api/v1/me/payments')).body.items[0]).toMatchObject({
      status: 'partial',
      amount: 500000,
      period: { kind: 'exception' },
    });
    expect(await BillingPeriod.countDocuments()).toBe(1);
  });
  it('keeps individual tuition and duration, validates discounts and sends exactly one confirmation', async () => {
    const f = await setup();
    await StudentProfile.updateOne({ userId: f.id }, { feeOverride: 3000000, defaultDuration: 3 });
    expect((await f.info()).body).toMatchObject({ fee: 3000000, months: 3 });
    expect((await f.receipt()).status).toBe(409);
    const rec = await f.receipt(2500000, { months: 3, expectedFee: 3000000 });
    expect(rec.status).toBe(201);
    const path = '/payments/' + rec.body.id + '/approve';
    expect((await f.post(path, { discount: 700000, reason: 'تخفیف تیم' })).status).toBe(422);
    expect((await f.post(path, { discount: 500000, reason: 'تخفیف تیم' })).status).toBe(200);
    expect(await BillingPeriod.findOne().lean()).toMatchObject({
      amountDue: 2500000,
      discount: 500000,
    });
    await Outbox.updateMany({}, { $set: { runAt: new Date(0) } });
    await dispatchNext(sms, new Date('2030-01-01T22:00:00Z'));
    expect(sent).toHaveLength(0);
    await dispatchNext(sms, new Date('2030-01-02T10:00:00Z'));
    await dispatchNext(sms, new Date('2030-01-02T10:01:00Z'));
    expect((await Outbox.findOne())?.payload).not.toHaveProperty('periodId');
    expect(sent.map((m) => m.template)).toEqual(['payment-approved']);
    expect(await Delivery.findOne().lean()).toMatchObject({ status: 'sent', attempts: 1 });
  });
  it('rejects stale settings, repeated receipt files, future payments and unauthorized financial access', async () => {
    const f = await setup();
    expect((await f.settings(0, 4000000)).status).toBe(409);
    expect((await f.info()).body.fee).toBe(2000000);
    expect((await f.receipt(2000000, { paidAt: addDays(tehranDate(), 1) })).status).toBe(422);
    const rec = await f.receipt();
    await f.post('/payments/' + rec.body.id + '/reject', { reason: 'مدرک ناکافی' });
    const previous = await PaymentModel.findById(rec.body.id);
    expect(
      (await f.receipt(2000000, { receiptFileId: String(previous!.receiptFileId) })).status,
    ).toBe(409);
    const assistant = await user('assistant', {
      mobile: '09123456006',
      permissions: ['files:read'],
    });
    const a = request.agent(app);
    await login(a, assistant.mobile);
    for (const path of [
      '/payments',
      '/settings',
      '/me/payments',
      '/students/' + f.id + '/membership',
      '/files/' + previous!.receiptFileId + '/url',
    ])
      expect((await a.get('/api/v1' + path)).status).toBe(403);
  });
  it('preserves remaining days, records discounts and stops duplicate manual and free records', async () => {
    const f = await setup(),
      today = tehranDate();
    const body = {
      studentId: f.id,
      amount: 1500000,
      discount: 500000,
      method: 'cash',
      expectedFee: 2000000,
      settingsRevision: 1,
      months: 1,
      paidAt: today,
      requestId: crypto.randomUUID(),
      reason: 'تخفیف تیم',
    };
    expect((await f.post('/payments/manual', body)).status).toBe(201);
    expect((await f.post('/payments/manual', body)).status).toBe(409);
    const first = (await f.info()).body.through;
    const path = '/students/' + f.id + '/periods',
      gift = { kind: 'free', months: 2, requestId: crypto.randomUUID() };
    expect((await f.post(path, gift)).status).toBe(422);
    expect((await f.post(path, { ...gift, reason: 'جایزه مسابقه' })).status).toBe(201);
    expect((await f.post(path, { ...gift, reason: 'جایزه مسابقه' })).status).toBe(409);
    const periods = await BillingPeriod.find().sort({ startDate: 1 });
    expect(periods).toHaveLength(2);
    expect(periods[0]?.amountDue).toBe(1500000);
    expect(periods[1]?.startDate).toBe(addDays(first, 1));
    expect(periods[1]?.amountDue).toBe(0);
  });
  it.each([3, 1, 0])(
    'deduplicates reminders at d%s and cancels queued deliveries on renewal',
    async (days) => {
      const f = await setup(),
        now = new Date('2030-03-19T06:00:00Z'),
        today = tehranDate(now);
      const endDate = addDays(today, days);
      await BillingPeriod.create({ studentId: f.id, startDate: '2030-03-01', endDate });
      await scheduleReminders(now);
      await scheduleReminders(now);
      expect(await Notification.countDocuments({ type: 'membership.reminder' })).toBe(1);
      expect(await Delivery.countDocuments()).toBe(1);
      await BillingPeriod.create({
        studentId: f.id,
        startDate: addDays(endDate, 1),
        endDate: '2030-05-01',
      });
      await Outbox.updateMany({}, { $set: { runAt: new Date(0) } });
      await dispatchNext(sms, now);
      expect(sent).toHaveLength(0);
      expect((await Delivery.findOne())?.status).toBe('cancelled');
    },
  );
});

describe('student notification preferences and device lifecycle', () => {
  const keys = webpush.generateVAPIDKeys();
  const payload = {
    endpoint: 'https://fcm.googleapis.com/fcm/send/zfr-test-only',
    keys: { auth: 'a'.repeat(22), p256dh: keys.publicKey },
  };
  const now = () => new Date(tehranDate() + 'T09:00:00Z');
  async function setup() {
    const u = await user();
    const local = createApp(
      loadConfig({
        NODE_ENV: 'test',
        MONGODB_URI: replica.getUri('zfr_test'),
        VAPID_SUBJECT: 'https://example.test',
        VAPID_PUBLIC_KEY: keys.publicKey,
        VAPID_PRIVATE_KEY: keys.privateKey,
      }),
      { sms, storage },
    );
    const agent = request.agent(local),
      auth = await login(agent);
    const send = (path: string, data: object, verb: 'put' | 'delete' | 'post' = 'post') =>
      agent[verb]('/api/v1' + path)
        .set('Origin', origin)
        .set('X-ZFR-CSRF', auth.body.csrfToken)
        .send(data);
    const queue = async (key: string) => {
      await mongoose.connection.transaction(async (session) => {
        await notify(session, u._id, 'payment.approved', 'مبلغ محرمانه', key, {
          name: 'نام محرمانه',
          mobile: u.mobile,
          template: 'payment-approved',
        });
      });
      await Outbox.updateMany({}, { $set: { runAt: new Date(0) } });
    };
    return { agent, queue, send };
  }
  it('checks device consent and provider URLs and keeps in-panel alerts when SMS is off', async () => {
    const { agent, queue, send } = await setup();
    expect((await agent.get('/api/v1/me/notification-preferences')).body).toMatchObject({
      push: false,
      sms: true,
      subscribed: false,
      publicKey: keys.publicKey,
    });
    expect(
      (await agent.post('/api/v1/push/subscriptions').set('Origin', origin).send(payload)).status,
    ).toBe(403);
    expect(
      (
        await send('/push/subscriptions', {
          ...payload,
          endpoint: 'https://unknown.example.test/device',
        })
      ).status,
    ).toBe(422);
    expect(
      (await send('/me/notification-preferences', { push: 'yes', sms: false }, 'put')).status,
    ).toBe(422);
    expect((await send('/push/subscriptions', payload)).status).toBe(201);
    expect((await send('/push/subscriptions', payload)).status).toBe(201);
    expect(await Subscription.countDocuments()).toBe(1);
    await send('/me/notification-preferences', { sms: false, push: true }, 'put');
    await queue('once');
    await queue('once');
    expect(await Notification.countDocuments()).toBe(1);
    expect(await Delivery.countDocuments()).toBe(1);
    const received: string[] = [];
    const sender = async (_: unknown, data: string) => {
      received.push(data);
    };
    expect(await dispatchNext(sms, new Date(tehranDate() + 'T01:00:00Z'), undefined, sender)).toBe(
      false,
    );
    await dispatchNext(sms, now(), undefined, sender);
    expect(received).toHaveLength(1);
    expect(Object.keys(JSON.parse(received[0]!))).toEqual(['tag']);
    expect((await Delivery.findOne())?.status).toBe('sent');
    expect(sent).toHaveLength(0);
    await queue('opt-out');
    await send('/me/notification-preferences', { sms: false, push: false }, 'put');
    await dispatchNext(sms, now(), undefined, sender);
    expect(received).toHaveLength(1);
    expect(await Delivery.countDocuments({ status: 'cancelled' })).toBe(1);
    expect((await send('/push/subscriptions', {}, 'delete')).status).toBe(204);
    expect(await Subscription.countDocuments()).toBe(0);
  });
  it('removes just this device on logout and cancels already queued push and muted SMS', async () => {
    const { queue, send } = await setup();
    await send('/push/subscriptions', payload);
    await queue('logout');
    await send('/me/notification-preferences', { push: true, sms: false }, 'put');
    expect((await send('/auth/logout', {})).status).toBe(204);
    expect(await Subscription.countDocuments()).toBe(0);
    let count = 0;
    for (let i = 0; i < 2; i++)
      await dispatchNext(sms, now(), undefined, async () => {
        count++;
      });
    expect(count).toBe(0);
    expect(sent).toHaveLength(0);
    expect(await Delivery.countDocuments({ status: 'cancelled' })).toBe(2);
  });
  it('cancels the queued push reminder when the student renews before delivery', async () => {
    const { send } = await setup();
    await send('/push/subscriptions', payload);
    await send('/me/notification-preferences', { push: true, sms: false }, 'put');
    const studentId = (await User.findOne({ role: 'student' }))!._id;
    const day = tehranDate(now());
    await BillingPeriod.create({ studentId, startDate: addDays(day, -28), endDate: day });
    await scheduleReminders(now());
    await scheduleReminders(now());
    expect(await Delivery.countDocuments({ channel: 'push' })).toBe(1);
    await BillingPeriod.create({
      studentId,
      startDate: addDays(day, 1),
      endDate: addDays(day, 30),
    });
    await Outbox.updateMany({}, { $set: { runAt: new Date(0) } });
    let count = 0;
    await dispatchNext(sms, now(), undefined, async () => {
      count++;
    });
    expect(count).toBe(0);
    expect((await Delivery.findOne())?.status).toBe('cancelled');
  });
  it('backs off transient push failures and stops at three attempts', async () => {
    const { queue, send } = await setup();
    await send('/push/subscriptions', payload);
    await send('/me/notification-preferences', { push: true, sms: false }, 'put');
    await queue('retry');
    let count = 0;
    const tick = (minutes: number) =>
      dispatchNext(sms, new Date(now().valueOf() + minutes * 60000), undefined, async () => {
        count++;
        throw new Error('test delivery failed');
      });
    expect(await tick(0)).toBe(true);
    expect(await tick(0)).toBe(false);
    expect(await tick(1)).toBe(true);
    expect(await tick(2)).toBe(false);
    expect(await tick(3)).toBe(true);
    expect(await tick(10)).toBe(false);
    expect(count).toBe(3);
    expect(await Delivery.countDocuments({ channel: 'push', attempts: 3, status: 'failed' })).toBe(
      1,
    );
  });
  it.each([404, 410])(
    'deletes an expired push endpoint on %s and does not retry',
    async (statusCode) => {
      const { queue, send } = await setup();
      await send('/push/subscriptions', payload);
      await send('/me/notification-preferences', { push: true, sms: false }, 'put');
      await queue('expired');
      await dispatchNext(sms, now(), undefined, async () => {
        throw { statusCode };
      });
      expect(await Subscription.countDocuments()).toBe(0);
      expect((await Delivery.findOne())?.status).toBe('cancelled');
    },
  );
});

describe('coach reports and operations', () => {
  it('reconciles daily and monthly income, filters, pages and audited RTL spreadsheets', async () => {
    const coach = await user('coach'),
      student = await user('student', { mobile: '09123456000' }),
      agent = request.agent(app);
    await login(agent);
    const today = tehranDate(),
      studentId = student._id;
    const base = {
      studentId,
      studentName: '=2+2',
      paidAt: today,
      amount: 5000,
      amountDueSnapshot: 6000,
      method: 'card' as const,
      months: 1,
    };
    await PaymentModel.create([
      ...Array.from({ length: 31 }, () => ({
        ...base,
        status: 'approved' as const,
        discount: 1000,
      })),
      { ...base, status: 'pending' },
      { ...base, status: 'rejected' },
      { ...base, method: 'free', status: 'approved', amount: 0 },
      { ...base, status: 'approved', paidAt: addDays(today, -65) },
      { ...base, status: 'partial' },
    ]);
    const partial = await PaymentModel.create({
      ...base,
      status: 'partial',
      amount: 3000,
      studentName: 'رضايی',
    });
    await BillingPeriod.create({
      studentId,
      paymentId: partial._id,
      startDate: today,
      endDate: addDays(today, 30),
      kind: 'exception',
    });
    const dash = await agent.get('/api/v1/reports/dashboard').expect(200);
    expect(dash.body).toMatchObject({
      daily: 158000,
      monthly: 158000,
      receipts: 32,
      counts: { pending: 1 },
    });
    const second = await agent.get('/api/v1/reports/income?page=2').expect(200);
    expect(second.body).toMatchObject({ total: 32, pages: 2, amount: 158000 });
    expect(second.body.items).toHaveLength(2);
    expect(
      (await agent.get('/api/v1/reports/income').query({ q: 'رضایی', filter: 'partial' })).body,
    ).toMatchObject({ amount: 3000, total: 1 });
    expect((await agent.get('/api/v1/reports/debtors')).body).toMatchObject({
      amount: 4000,
      total: 2,
    });
    const excel = await agent
      .get('/api/v1/reports/export?kind=income&page=2')
      .buffer(true)
      .parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (c) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(excel.body);
    const sheet = book.worksheets[0]!;
    expect(sheet.views[0]?.rightToLeft).toBe(true);
    expect(sheet.rowCount).toBe(34);
    expect(sheet.getCell('E1').value).toBe(dash.body.monthly / 10);
    expect(sheet.getRows(3, 32)!.reduce((sum, r) => sum + Number(r.getCell(5).value), 0)).toEqual(
      second.body.amount / 10,
    );
    expect(sheet.getCell('A5').value).toBe('=2+2');
    expect(
      await Audit.countDocuments({ actorId: coach._id, action: 'report.export', target: 'income' }),
    ).toBe(1);
    for (const args of [
      { from: today },
      { from: today, to: addDays(today, -1) },
      { from: today, to: addDays(today, 366) },
      { filter: 'unknown' },
      { page: 0 },
    ])
      await agent.get('/api/v1/reports/income').query(args).expect(422);
  });
  it('counts renewals after first membership, current grants, expiring terms and PDF errors', async () => {
    await user('coach');
    const agent = request.agent(app);
    await login(agent);
    const student = await user('student', { mobile: '09123456000' }),
      studentId = student._id,
      today = tehranDate();
    await StudentProfile.create({
      userId: studentId,
      name: student.name,
      searchName: student.name,
      type: 'online',
    });
    await BillingPeriod.create({
      studentId,
      startDate: addDays(today, -30),
      endDate: addDays(today, -1),
    });
    const term = await BillingPeriod.create({
      studentId,
      startDate: today,
      endDate: addDays(today, 3),
    });
    const plan = await Assignment.create({
      studentId,
      title: 'تمرین قدرتی',
      days: [],
      state: 'published',
      startDate: today,
    });
    const version = await Version.create({
      studentId,
      assignmentId: plan._id,
      pdfStatus: 'failed',
      snapshot: { startDate: today, endDate: today },
      number: 1,
    });
    expect((await agent.get('/api/v1/reports/students?filter=missing')).body.total).toBe(1);
    await AccessGrant.create({ studentId, versionId: version._id, billingPeriodId: term._id });
    expect((await agent.get('/api/v1/reports/dashboard')).body.counts).toMatchObject({
      total: 1,
      online: 1,
      active: 1,
      expiring: 1,
      failed: 1,
      missing: 0,
    });
    expect((await agent.get('/api/v1/reports/programs?filter=failed')).body.total).toBe(1);
    expect((await agent.get('/api/v1/reports/renewals')).body.total).toBe(1);
  });
  it.each(['assistant', 'student'] as const)(
    'keeps reports, deliveries and settings away from %s',
    async (role) => {
      await user(role);
      const agent = request.agent(app);
      await login(agent);
      for (const path of [
        'reports/dashboard',
        'reports/income',
        'reports/export?kind=income',
        'settings/studio',
        'settings/sms',
        'notifications/deliveries',
      ])
        await agent.get('/api/v1/' + path).expect(403);
    },
  );
  it('protects notification ownership and does not expose gateway details in failure logs', async () => {
    const a = await user('coach'),
      b = await user('student', { mobile: '09123456000' }),
      agent = request.agent(app),
      auth = await login(agent);
    const [first, other] = await Notification.create([
      { userId: a._id, dedupeKey: 'mine', message: 'خبر' },
      { userId: b._id, dedupeKey: 'theirs' },
    ]);
    await Delivery.create({
      notificationId: first!._id,
      dedupeKey: 'private-ref',
      status: 'failed',
      error: 'gateway-internals',
    });
    const post = (path: string) =>
      agent
        .post('/api/v1/notifications/' + path)
        .set('Origin', origin)
        .set('X-ZFR-CSRF', auth.body.csrfToken);
    await agent.post('/api/v1/notifications/read-all').set('Origin', origin).expect(403);
    await post(other!._id + '/read').expect(404);
    expect((await agent.get('/api/v1/notifications/unread-count')).body.count).toBe(1);
    await post(first!._id + '/read').expect(204);
    await post(first!._id + '/read').expect(204);
    expect((await agent.get('/api/v1/notifications?read=no')).body.total).toBe(0);
    expect((await agent.get('/api/v1/notifications?read=yes')).body.total).toBe(1);
    await post('read-all').expect(204);
    expect((await Notification.findById(other!._id))?.readAt).toBeNull();
    const log = await agent.get('/api/v1/notifications/deliveries').expect(200);
    expect(log.body.total).toBe(1);
    expect(
      (await agent.get('/api/v1/notifications/deliveries').query({ q: 'ناشناس' })).body.total,
    ).toBe(0);
    expect(
      (await agent.get('/api/v1/notifications/deliveries').query({ q: 'آزمایشی', channel: 'sms' }))
        .body.total,
    ).toBe(1);
    expect(log.text).not.toMatch(/gateway-internals|private-ref/);
  });
  it('renders all five team notices and keeps dynamic version and reminder information', async () => {
    const member = await user();
    const keys = Object.keys(defaultPanelMessages);
    expect(keys).toHaveLength(5);
    await mongoose.connection.transaction(async (session) => {
      for (const type of keys)
        await notify(
          session,
          member._id,
          type,
          type === 'program.published' ? 'نسخه ۲ منتشر شد.' : 'امروز آخرین روز عضویت شماست.',
          'text:' + type,
          { name: 'مریم', mobile: member.mobile, template: 'test' },
        );
    });
    const notices = await Notification.find({ userId: member._id }).lean();
    expect(notices).toHaveLength(5);
    for (const n of notices) {
      expect(n.message).toContain('مریم عزیز');
      expect(n.message).not.toMatch(/\{(message|name)\}/);
    }
    expect(notices.find((n) => n.type === 'program.published')?.message).toContain('نسخه ۲');
    expect(notices.find((n) => n.type === 'membership.reminder')?.message).toContain(
      'امروز آخرین روز',
    );
  });
  it('validates, normalizes and applies settings with optimistic concurrency', async () => {
    await user('coach');
    const agent = request.agent(app),
      auth = await login(agent);
    const initial = (await agent.get('/api/v1/settings/studio')).body;
    const save = (value: unknown) =>
      agent
        .put('/api/v1/settings/studio')
        .set('Origin', origin)
        .set('X-ZFR-CSRF', auth.body.csrfToken)
        .send(value as object);
    expect(initial.messages).toEqual(defaultPanelMessages);
    await save({ ...initial, smsSender: 'not-a-line' }).expect(422);
    await save({ ...initial, defaultDuration: 25 }).expect(422);
    await save({ ...initial, logo: 'data:image/png;base64,AAAA' }).expect(422);
    await save({ ...initial, reminderDays: [1, 1] }).expect(422);
    const logo = await sharp({
      create: { width: 10, height: 10, channels: 3, background: 'white' },
    })
      .png()
      .toBuffer();
    const saved = await save({
      ...initial,
      logo: 'data:image/png;base64,' + logo.toString('base64'),
      defaultDuration: 4,
      smsSender: '۳۰۰۰۱۲۳۴',
      reminderDays: [1],
      messages: { 'membership.reminder': '{name} عزیز، {message}' },
    }).expect(200);
    expect(saved.body.logo).toMatch(/^data:image\/webp/);
    expect(saved.body.revision).toBe(1);
    expect(saved.body.smsSender).toBe('30001234');
    expect(await configuredSmsSender()).toBe('30001234');
    await save(initial).expect(409);
    const { body } = await agent
      .post('/api/v1/students')
      .set('Origin', origin)
      .set('X-ZFR-CSRF', auth.body.csrfToken)
      .send({ name: 'شاگرد جدید', mobile: '09123456000' })
      .expect(201);
    expect(body.student.defaultDuration).toBe(4);
    const today = tehranDate();
    await BillingPeriod.create({
      studentId: body.student.id,
      startDate: today,
      endDate: addDays(today, 3),
    });
    await scheduleReminders();
    expect(await Notification.countDocuments()).toBe(0);
    await scheduleReminders(new Date(Date.now() + 2 * 86400000));
    expect((await Notification.findOne())?.message).toContain('شاگرد جدید عزیز،');
    expect((await agent.get('/api/v1/settings/sms')).body.connected).toBe(false);
  });
});

describe('phase 8 recovery and monitoring', () => {
  it('restores a private file and account without live sessions and verifies integrity before use', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'zfr-backup-test-'));
    try {
      const source = await user(),
        agent = request.agent(app);
      await login(agent);
      const bytes = await sharp({
        create: { width: 50, height: 50, channels: 3, background: 'orange' },
      })
        .webp()
        .toBuffer();
      const photoKey = 'progress/test-private.webp';
      objects.set(photoKey, bytes);
      await PrivateFile.create({
        key: photoKey,
        mime: 'image/webp',
        size: bytes.length,
        kind: 'progress',
        ownerStudentId: source._id,
        uploadedBy: source._id,
        progressDate: tehranDate(),
        angle: 'front',
        shared: false,
        revision: 0,
      });
      const key = 'avatar/test-file.webp';
      objects.set(key, bytes);
      await PrivateFile.create({
        key,
        mime: 'image/webp',
        size: bytes.length,
        kind: 'avatar',
        ownerStudentId: source._id,
        uploadedBy: source._id,
      });
      const config = loadConfig({
        MONGODB_URI: replica.getUri('zfr_test'),
        NODE_ENV: 'test',
        BACKUP_DIR: folder,
        BACKUP_KEY: randomBytes(32).toString('base64'),
      });
      const copy = await makeBackup(config, {
        ...storage,
        async read(k) {
          return objects.get(k)!;
        },
      });
      expect(copy.files).toBe(2);
      const asset = join(folder, copy.id, 'asset-0');
      const file = await readFile(asset);
      expect(file.equals(bytes)).toBe(false);
      const db = mongoose.connection.getClient().db('zfr_restore_test');
      const restored = new Map<string, Buffer>();
      const sink = {
        ...storage,
        async put(k: string, b: Buffer) {
          restored.set(k, b);
        },
      };
      await writeFile(asset, file.subarray(0, file.length - 3));
      await expect(restoreBackup(config, copy.id, db, sink)).rejects.toThrow();
      expect(await db.listCollections().toArray()).toHaveLength(0);
      await writeFile(asset, file);
      expect(await restoreBackup(config, copy.id, db, sink)).toEqual(copy);
      expect(restored.get(key)?.equals(bytes)).toBe(true);
      expect(restored.get(photoKey)?.equals(bytes)).toBe(true);
      expect(
        await db.collection(PrivateFile.collection.name).findOne({ key: photoKey }),
      ).toMatchObject({ kind: 'progress', shared: false, angle: 'front' });
      expect(await db.collection(User.collection.name).countDocuments({ _id: source._id })).toBe(1);
      expect(await db.collection(Session.collection.name).countDocuments()).toBe(0);
      await expect(restoreBackup(config, copy.id, db, sink)).rejects.toThrow(
        'RESTORE_REQUIRES_EMPTY_DATABASE',
      );
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });
  it('restricts operational metrics, omits mobile numbers and deduplicates error alerts', async () => {
    await user('coach');
    const student = await user('student', { mobile: '09123456000' });
    const a = request.agent(app),
      b = request.agent(app);
    await login(a);
    await login(b, student.mobile);
    await recordOtp(true);
    await recordOtp(false);
    await reportFailure('backup');
    await reportFailure('backup');
    expect(await Notification.countDocuments({ type: 'system.failed' })).toBe(1);
    const response = await a.get('/api/v1/settings/operations').expect(200);
    expect(response.body).toMatchObject({ smsAccepted: 1, smsFailed: 1, workerActive: false });
    expect(response.text).not.toContain(student.mobile);
    await b.get('/api/v1/settings/operations').expect(403);
    await request(app).get('/api/v1/settings/operations').expect(401);
  });
  it('enforces panel roles on all management and self-service routes before reading or writing', async () => {
    const coach = await user('coach');
    const student = await user('student', { mobile: '09123456000' });
    const manager = request.agent(app),
      learner = request.agent(app);
    const managerAuth = await login(manager, coach.mobile);
    const learnerAuth = await login(learner, student.mobile);
    const adminRoutes = {
      get: [
        'settings',
        'settings/studio',
        'settings/operations',
        'settings/sms',
        'payments',
        'students',
        'students/:id',
        'students/:id/notes',
        'students/:id/membership',
        'students/:id/workouts',
        'students/:id/progress',
        'students/:id/progress/records',
        'students/:id/progress/photos/:id',
        'programs',
        'programs/:id',
        'programs/:id/versions',
        'templates',
        'calendar',
        'exercises',
        'reports/dashboard',
        'reports/export',
        'reports/students',
        'notifications/deliveries',
        'coach/overview',
      ],
      put: [
        'settings',
        'settings/studio',
        'students/:id/progress/:id',
        'students/:id/progress/:id/feedback',
        'students/:id/freezes',
      ],
      patch: ['students/:id', 'programs/:id', 'exercises/:id'],
      post: [
        'students',
        'students/:id/notes',
        'students/:id/progress',
        'students/:id/activate',
        'students/:id/freezes',
        'students/:id/deactivate',
        'students/:id/reset-password',
        'students/:id/archive',
        'students/:id/periods',
        'payments/manual',
        'payments/:id/approve',
        'payments/:id/settle',
        'payments/:id/partial',
        'payments/:id/reject',
        'programs',
        'programs/:id/ready',
        'programs/:id/publish',
        'programs/:id/copy',
        'templates',
        'templates/:id/apply',
        'exercises',
        'exercises/:id/archive',
        'versions/:id/pdf/retry',
      ],
    };
    const studentRoutes = {
      get: [
        'me/dashboard',
        'me/programs',
        'me/versions/:id',
        'me/workouts',
        'me/progress',
        'me/progress/records',
        'me/progress/photos/:id',
        'me/workouts/current',
        'me/membership',
        'me/payments',
        'me/profile',
        'me/overview',
      ],
      patch: ['me/profile'],
      post: ['me/freezes', 'me/payments', 'me/workouts', 'me/progress', 'me/progress/photos'],
      put: ['me/freezes', 'me/workouts/:id', 'me/progress/:id', 'me/progress/photos/:id'],
    };
    for (const [routes, agent, auth] of [
      [adminRoutes, learner, learnerAuth],
      [studentRoutes, manager, managerAuth],
    ] as const) {
      for (const verb of ['get', 'put', 'patch', 'post'] as const) {
        for (const path of routes[verb]) {
          const endpoint = '/api/v1/' + path.replace(':id', String(student._id));
          const response = await agent[verb](endpoint)
            .set('Origin', origin)
            .set('X-ZFR-CSRF', auth.body.csrfToken);
          expect(response.status, verb + ' ' + path).toBe(403);
          expect(response.body.error.code).toBe('FORBIDDEN');
          await request(app)[verb](endpoint).set('Origin', origin).expect(401);
        }
      }
    }
  });
  it('serves a small concurrent read workload with isolated fixtures', async () => {
    await user('coach');
    const session = await login(request.agent(app));
    const cookie = session.headers['set-cookie']![0]!.split(';')[0]!;
    await StudentProfile.insertMany(
      Array.from({ length: 100 }, (_, i) => ({
        userId: new mongoose.Types.ObjectId(),
        name: 'شاگرد ' + i,
        searchName: 'شاگرد ' + i,
        type: 'online',
      })),
    );
    const paths = [
      'reports/dashboard',
      'reports/students',
      'students',
      'notifications/unread-count',
      'settings/operations',
    ];
    const times: number[] = [];
    for (let round = 0; round < 10; round++)
      await Promise.all(
        paths.map(async (path) => {
          const start = performance.now();
          const result = await request(app)
            .get('/api/v1/' + path)
            .set('Cookie', cookie)
            .expect(200);
          if (path === 'reports/dashboard') expect(result.body.counts.total).toBe(100);
          times.push(performance.now() - start);
        }),
      );
    times.sort((a, b) => a - b);
    console.info(
      'Local read sample, 100 profiles, concurrency 5, requests',
      times.length,
      'p95 ms',
      Math.round(times[47]!),
    );
    expect(times).toHaveLength(50);
  });
});
describe('progress and consent', () => {
  async function people() {
    const local = createApp(
      loadConfig({ NODE_ENV: 'test', APP_ORIGIN: origin, MONGODB_URI: replica.getUri('zfr_test') }),
      {
        sms,
        storage: {
          ...storage,
          async read(key) {
            return objects.get(key)!;
          },
        },
      },
    );
    const make = async (role: Role, mobile: string) => {
      const account = await user(role, { mobile }),
        agent = request.agent(local),
        auth = await login(agent, mobile);
      return {
        id: String(account._id),
        agent,
        headers: { Origin: origin, 'X-ZFR-CSRF': auth.body.csrfToken },
      };
    };
    const coach = await make('coach', '09123456001'),
      student = await make('student', '09123456002'),
      other = await make('student', '09123456003');
    const mine = '/api/v1/me/progress',
      path = '/api/v1/students/' + student.id + '/progress';
    return { coach, student, other, mine, path };
  }
  it('checks ownership, simultaneous writes, revisions, reviews and archive locks', async () => {
    const { coach, student, other, mine, path } = await people();
    const data = { date: tehranDate(), values: { weightKg: 85.5, waistCm: 82 }, note: 'گزارش' };
    const create = (body: unknown) =>
      student.agent
        .post(mine)
        .set(student.headers)
        .send(body as object);
    await student.agent.post(mine).set('Origin', origin).send(data).expect(403);
    await create({ ...data, studentId: other.id }).expect(422);
    await create({ ...data, values: {} }).expect(422);
    const writes = await Promise.all([create(data), create(data)]);
    expect(writes.map((r) => r.status).sort()).toEqual([201, 409]);
    const row = writes.find((r) => r.status === 201)!.body;
    expect(row).toMatchObject({ ...data, author: 'student', editable: true, revision: 0 });
    expect((await other.agent.get(mine).expect(200)).body.items).toEqual([]);
    expect((await coach.agent.get(path).expect(200)).body.items[0].editable).toBe(false);
    const item = mine + '/' + row.id,
      review = path + '/' + row.id;
    await other.agent.delete(item).set(other.headers).send({ revision: 0 }).expect(404);
    await coach.agent
      .put(review)
      .set(coach.headers)
      .send({ ...data, revision: 0 })
      .expect(403);
    await coach.agent.delete(review).set(coach.headers).send({ revision: 0 }).expect(403);
    await coach.agent
      .put(review + '/feedback')
      .set(coach.headers)
      .send({ feedback: 'خوب', revision: 0 })
      .expect(200);
    expect((await student.agent.get(mine)).body.items[0].feedback).toBe('خوب');
    await student.agent
      .put(item)
      .set(student.headers)
      .send({ ...data, revision: 0 })
      .expect(409);
    const edited = await student.agent
      .put(item)
      .set(student.headers)
      .send({ ...data, revision: 1, values: { weightKg: 84 } })
      .expect(200);
    expect(edited.body).toMatchObject({ feedback: '', revision: 2, values: { weightKg: 84 } });
    const earlier = await coach.agent
      .post(path)
      .set(coach.headers)
      .send({ ...data, date: addDays(data.date, -1) })
      .expect(201);
    expect(earlier.body).toMatchObject({ editable: true, author: 'coach' });
    await student.agent
      .delete(mine + '/' + earlier.body.id)
      .set(student.headers)
      .send({ revision: 0 })
      .expect(403);
    await student.agent
      .put(item)
      .set(student.headers)
      .send({ ...data, revision: 2, date: earlier.body.date })
      .expect(409);
    await student.agent.delete(item).set(student.headers).send({ revision: 2 }).expect(204);
    await User.updateOne({ _id: student.id }, { status: 'archived', archivedAt: new Date() });
    await coach.agent.post(path).set(coach.headers).send(data).expect(404);
    expect((await coach.agent.get(path).expect(200)).body.items).toHaveLength(1);
  });
  it('keeps progress restricted even for assistants with file permissions', async () => {
    const { path, mine } = await people();
    const assistant = await user('assistant', {
      mobile: '09123456004',
      permissions: ['files:write', 'students:read'],
    });
    const agent = request.agent(app);
    await login(agent, assistant.mobile);
    for (const url of [path, mine, path + '/records', path + '/photos/' + assistant._id])
      await agent.get(url).expect(403);
  });
  it('allows independent angles, prevents duplicate uploads and keeps sharing per photo', async () => {
    const { coach, student, other, mine, path } = await people();
    const bytes = await sharp({
      create: { width: 20, height: 30, channels: 3, background: 'orange' },
    })
      .png()
      .toBuffer();
    const upload = (angle: string, shared: string) =>
      student.agent
        .post(mine + '/photos')
        .set(student.headers)
        .field('date', tehranDate())
        .field('shared', shared)
        .field('angle', angle)
        .attach('file', bytes, 'x.png');
    const writes = await Promise.all([upload('front', 'true'), upload('front', 'true')]);
    expect(writes.map((r) => r.status).sort()).toEqual([201, 409]);
    const front = writes.find((r) => r.status === 201)!.body;
    const side = await upload('side', 'false').expect(201);
    expect(objects.size).toBe(2);
    expect((await coach.agent.get(path)).body.photos).toEqual([front]);
    expect((await student.agent.get(mine)).body.photos).toHaveLength(2);
    await coach.agent.get(path + '/photos/' + side.body.id).expect(404);
    await other.agent
      .put(mine + '/photos/' + side.body.id)
      .set(other.headers)
      .send({ revision: 0, shared: true })
      .expect(409);
    await other.agent
      .delete(mine + '/photos/' + front.id)
      .set(other.headers)
      .send({ revision: 0 })
      .expect(409);
    await student.agent
      .delete(mine + '/photos/' + front.id)
      .set(student.headers)
      .send({ revision: 1 })
      .expect(409);
    await coach.agent.get(path + '/photos/' + front.id).expect(200);
  });
  it('re-encodes photos, keeps them private, revokes reads and retries object deletion', async () => {
    const { coach, student, other, mine, path } = await people();
    const photo = await sharp({
      create: { width: 24, height: 40, channels: 3, background: 'orange' },
    })
      .jpeg()
      .withMetadata()
      .toBuffer();
    const upload = (buffer: Buffer, angle = 'front') =>
      student.agent
        .post(mine + '/photos')
        .set(student.headers)
        .field('date', tehranDate())
        .field('angle', angle)
        .attach('file', buffer, 'photo.jpg');
    await upload(Buffer.from('<svg></svg>')).expect(422);
    await upload(Buffer.alloc(5 * 1024 * 1024 + 20000)).expect(422);
    await upload(photo, 'invalid').expect(422);
    await student.agent
      .post('/api/v1/files')
      .set(student.headers)
      .field('kind', 'progress')
      .attach('file', photo, 'photo.jpg')
      .expect(422);
    const created = await upload(photo).expect(201);
    const { id } = created.body;
    expect(created.body).toMatchObject({ revision: 0, shared: false });
    expect(created.body).not.toHaveProperty('key');
    await upload(photo).expect(409);
    const endpoint = '/photos/' + id,
      own = mine + endpoint,
      shared = path + endpoint;
    const image = await student.agent.get(own).expect(200);
    expect(image.headers['cache-control']).toContain('no-store');
    const metadata = await sharp(image.body).metadata();
    expect(metadata.format).toBe('webp');
    expect(metadata.exif).toBeUndefined();
    expect((await coach.agent.get(path)).body.photos).toEqual([]);
    await coach.agent.get(shared).expect(404);
    await other.agent.get(own).expect(404);
    for (const url of ['url', 'content'])
      for (const person of [student, coach, other])
        await person.agent.get('/api/v1/files/' + id + '/' + url).expect(404);
    const toggle = (revision: number, shared: boolean) =>
      student.agent.put(own).set(student.headers).send({ revision, shared });
    await toggle(0, true).expect(200);
    await coach.agent.get(shared).expect(200);
    await other.agent.get(own).expect(404);
    expect((await coach.agent.get(path)).body.photos).toHaveLength(1);
    await toggle(0, false).expect(409);
    await toggle(1, false).expect(200);
    await coach.agent.get(shared).expect(404);
    await student.agent.delete(own).set(student.headers).send({ revision: 2 }).expect(204);
    await student.agent.get(own).expect(404);
    expect(objects.size).toBe(1);
    await dispatchNext(
      sms,
      new Date(),
      trainingJobs({
        ...storage,
        async remove() {
          throw new Error('offline');
        },
      }),
    );
    expect(objects.size).toBe(1);
    await dispatchNext(sms, new Date(Date.now() + 3600000), trainingJobs(storage));
    expect(objects.size).toBe(0);
  });
});
