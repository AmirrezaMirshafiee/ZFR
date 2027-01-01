// Disposable, loopback-only studio for manual acceptance. Never read a real DB URI,
// OTP or storage credentials from the environment, even if a .env file is present.
import { randomBytes, randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { addDays, normalizeSearch, tehranDate } from '@zfr/shared';
import { createApp } from '../apps/api/src/app.js';
import { loadConfig } from '../apps/api/src/core/config.js';
import { connectDb } from '../apps/api/src/core/db.js';
import { dispatchNext } from '../apps/api/src/core/jobs/outbox.js';
import { User } from '../apps/api/src/core/models.js';
import { hashPassword } from '../apps/api/src/core/security.js';
import { BillingPeriod, Settings } from '../apps/api/src/modules/billing/models.js';
import { finishDueFreezes } from '../apps/api/src/modules/billing/freeze.js';
import { scheduleReminders } from '../apps/api/src/modules/billing/reminders.js';
import type { FileStorage } from '../apps/api/src/modules/files/routes.js';
import { Preference } from '../apps/api/src/modules/notifications/push.js';
import { StudentProfile } from '../apps/api/src/modules/students/models.js';
import { seedExercises } from '../apps/api/src/modules/training/catalog.js';
import { trainingJobs } from '../apps/api/src/modules/training/jobs.js';
import { ExerciseModel } from '../apps/api/src/modules/training/models.js';

const replica = await MongoMemoryReplSet.create({
  binary: { version: '8.2.2' },
  replSet: { count: 1, ip: '127.0.0.1' },
});
try {
  const config = loadConfig({
    NODE_ENV: 'test',
    APP_ORIGIN: 'http://127.0.0.1:3002',
    MONGODB_URI: replica.getUri('zfr_demo'),
    PORT: '4002',
  });
  await connectDb(config.MONGODB_URI);
  await seedExercises();
  const files = new Map<string, Buffer>();
  const storage: FileStorage = {
    async put(key, body) {
      files.set(key, body);
    },
    async remove(key) {
      files.delete(key);
    },
    async read(key) {
      return files.get(key)!;
    },
    async signedUrl() {
      throw Error('Files are served by the local demo only.');
    },
  };
  const sms = {
    available: false,
    async send() {
      throw Error('SMS_DISABLED');
    },
  };
  const app = createApp(config, { storage, sms });
  const password = 'Demo-' + randomBytes(8).toString('hex') + '-7';
  const passwordHash = await hashPassword(password);
  const today = tehranDate(),
    endDate = addDays(today, 28);
  const coach = await User.create({
    role: 'coach',
    mobile: '09120000001',
    name: 'مربی آزمایشی',
    passwordHash,
    mustChangePassword: false,
  });
  const students = await User.create(
    [
      'نگار نمونه',
      'آرمان نمونه',
      'سام نمونه',
      'لیلا نمونه',
      'علی نمونه',
      'سارا نمونه',
      'کیان نمونه',
      'مهسا نمونه',
      'نازنین نمونه',
      'امیر نمونه',
    ].map((name, index) => ({
      role: 'student' as const,
      mobile: '0912' + String(index + 2).padStart(7, '0'),
      name,
      status: index === 9 ? ('inactive' as const) : ('active' as const),
      passwordHash,
      mustChangePassword: false,
    })),
  );
  await StudentProfile.create(
    students.map((s, i) => ({
      userId: s._id,
      name: s.name,
      searchName: normalizeSearch(s.name!),
      type: i % 2 ? ('in_person' as const) : ('online' as const),
      feeOverride: i === 8 ? 0 : null,
    })),
  );
  await Preference.create(
    [coach, ...students].map((u) => ({ userId: u._id, sms: false, push: false })),
  );
  const fee = 15_000_000;
  await Settings.create({
    key: 'billing',
    revision: 1,
    defaultFee: fee,
    card: {
      number: '4111111111111111',
      holder: 'حساب آزمایشی',
      bank: 'بانک نمایشی',
      note: 'فقط برای آزمایش پنل است. پول واریز نکنید و فایل واقعی نفرستید.',
    },
  });
  await BillingPeriod.create(
    students.slice(0, 2).map((s) => ({ studentId: s._id, startDate: today, endDate })),
  );
  await BillingPeriod.create({
    studentId: students[4]!._id,
    startDate: addDays(today, -28),
    endDate: addDays(today, 1),
  });
  await scheduleReminders();

  // Publish through the same authenticated routes the coach uses.
  const agent = request.agent(app);
  const login = await agent
    .post('/api/v1/auth/login')
    .set('Origin', config.APP_ORIGIN)
    .send({ mobile: coach.mobile, password })
    .expect(200);
  const coachPost = (route: string, body: object) =>
    agent
      .post('/api/v1' + route)
      .set('Origin', config.APP_ORIGIN)
      .set('X-ZFR-CSRF', login.body.csrfToken)
      .send(body);
  // A pending request gives the coach a review task without changing the term.
  const applicant = request.agent(app);
  const applicantLogin = await applicant
    .post('/api/v1/auth/login')
    .set('Origin', config.APP_ORIGIN)
    .send({ mobile: students[1]!.mobile, password })
    .expect(200);
  const applicantHeaders = {
    Origin: config.APP_ORIGIN,
    'X-ZFR-CSRF': applicantLogin.body.csrfToken,
  };
  await applicant
    .post('/api/v1/me/freezes')
    .set(applicantHeaders)
    .send({ resumeDate: addDays(today, 7), reason: 'درخواست نمونه برای یک هفته سفر' })
    .expect(204);
  await applicant.post('/api/v1/auth/logout').set(applicantHeaders).send({}).expect(204);
  const movement = async (nameFa: string, sets: number, reps: string, restSec = 0) => {
    const ex = await ExerciseModel.findOne({ nameFa }).orFail();
    return {
      id: String(ex._id),
      exerciseId: String(ex._id),
      nameSnapshot: nameFa,
      sets,
      reps,
      restSec,
    };
  };
  const post = (route: string, body: object) => coachPost('/programs' + route, body);
  const sample = {
    title: 'آشنایی با جلسهٔ کامل',
    startDate: today,
    endDate,
    days: [
      {
        id: 'sample',
        title: 'جلسهٔ نمونه',
        date: today,
        note: 'برای بررسی امکانات پنل تنظیم شده است.',
        warmup: [
          await movement('راه رفتن درجا', 1, '۱ دقیقه'),
          await movement('چرخش شانه‌ها', 1, '۸ تکرار'),
        ],
        items: [
          await movement('پرس سینه دمبل', 3, '۱۰', 60),
          await movement('قایقی سیم‌کش نشسته', 3, '۱۲', 60),
        ],
        blocks: [
          {
            id: 'sample-wod',
            title: 'تمرین ترکیبی',
            format: 'amrap',
            durationSec: 300,
            items: [
              await movement('ایر اسکوات بدون وزنه', 1, '۵'),
              await movement('گام روی باکس', 1, '۶'),
            ],
          },
        ],
        cooldown: [
          await movement('کشش پروانه داخل ران', 1, '۲۰ ثانیه'),
          await movement('کشش سینه کنار چهارچوب', 1, '۲۰ ثانیه'),
        ],
      },
    ],
  };
  async function publish(index: number, title = sample.title, start = today, end = endDate) {
    const draft = await post('', {
      ...sample,
      title,
      studentId: String(students[index]!._id),
      startDate: start,
      endDate: end,
      days: sample.days.map((day) => ({ ...day, date: start })),
    }).expect(201);
    const next = '/' + draft.body.id;
    const ready = await post(next + '/ready', { revision: draft.body.revision }).expect(200);
    const published = await post(next + '/publish', { revision: ready.body.revision }).expect(200);
    return published.body.version.id;
  }
  const versionId = await publish(0);
  // Only synthetic demo data. Leave today free for the student's own measurements.
  const profile = '/students/' + students[0]!._id + '/progress';
  for (const [i, weightKg] of [69.4, 69.1, 69.3, 68.7, 68.4, 68.1].entries())
    await coachPost(profile, {
      date: addDays(today, -36 + i * 7),
      values: { weightKg, waistCm: 78 - i * 0.5, armCm: 28 + i * 0.2 },
    }).expect(201);
  const learner = request.agent(app);
  const learnerLogin = await learner
    .post('/api/v1/auth/login')
    .set('Origin', config.APP_ORIGIN)
    .send({ mobile: students[0]!.mobile, password })
    .expect(200);
  const headers = { Origin: config.APP_ORIGIN, 'X-ZFR-CSRF': learnerLogin.body.csrfToken };
  const workout = await learner
    .post('/api/v1/me/workouts')
    .set(headers)
    .send({ versionId, dayId: 'sample' })
    .expect(201);
  const { id, revision, progress } = workout.body;
  progress.sets[2] = ['8', '10', '12'].map((kg) => ({ kg, done: true, reps: '10' }));
  progress.sets[3][0] = { kg: '20', reps: '12', done: true };
  await learner
    .put('/api/v1/me/workouts/' + id)
    .set(headers)
    .send({ revision, action: 'finish', progress })
    .expect(200);
  await learner.post('/api/v1/auth/logout').set(headers).send({}).expect(204);
  // Advance just this fixture from a granted program to an expired membership.
  const old = await BillingPeriod.create({
    studentId: students[3]!._id,
    startDate: addDays(today, -30),
    endDate: today,
  });
  await publish(3, 'دوره قبلی و فایل بایگانی', old.startDate, addDays(today, -1));
  old.endDate = addDays(today, -1);
  old.status = 'expired';
  await old.save();
  await publish(3, 'جلسه پس از تمدید');
  await coachPost('/students/' + students[8]!._id + '/periods', {
    kind: 'free',
    requestId: randomUUID(),
    months: 1,
    reason: 'دورهٔ مهمان تیم ظفر',
  }).expect(201);
  // Route the sample receipts through the same file validation and review as a manual submission.
  const image = await sharp(
    Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="560" height="190"><rect width="560" height="190" fill="#eef1f5"/><text x="280" y="104" text-anchor="middle" font-family="sans-serif" font-size="26">ZFR DEMO / NO PAYMENT</text></svg>',
    ),
  )
    .png()
    .toBuffer();
  for (const index of [5, 6, 7]) {
    const member = request.agent(app);
    const auth = await member
      .post('/api/v1/auth/login')
      .set('Origin', config.APP_ORIGIN)
      .send({ mobile: students[index]!.mobile, password })
      .expect(200);
    const send = (route: string) =>
      member
        .post('/api/v1' + route)
        .set('Origin', config.APP_ORIGIN)
        .set('X-ZFR-CSRF', auth.body.csrfToken);
    const file = await send('/files')
      .field('kind', 'receipt')
      .attach('file', image, 'example.png')
      .expect(201);
    const receipt = await send('/me/payments')
      .send({
        amount: index === 7 ? fee / 2 : fee,
        expectedFee: fee,
        months: 1,
        settingsRevision: 1,
        receiptFileId: file.body.id,
        paidAt: today,
        trackingNo: '10000' + index,
      })
      .expect(201);
    if (index === 6)
      await coachPost('/payments/' + receipt.body.id + '/reject', {
        reason: 'تصویر رسید خوانا نیست. لطفاً تصویر واضح‌تری بفرستید.',
      }).expect(200);
    if (index === 7)
      await coachPost('/payments/' + receipt.body.id + '/partial', {
        reason: 'نیمی از شهریه دریافت شد. برای تسویه با مربی هماهنگ کنید.',
        exception: false,
      }).expect(200);
    await send('/auth/logout').send({}).expect(204);
  }

  const jobs = trainingJobs(storage);
  let stop = false;
  let nextFreezeCheck = 0;
  async function processJobs() {
    if (stop) return;
    try {
      if (Date.now() >= nextFreezeCheck) {
        nextFreezeCheck = Date.now() + 60_000;
        await finishDueFreezes();
      }
      await dispatchNext(sms, new Date(), jobs);
    } catch {
      console.warn('Demo job failed.');
    }
    if (!stop) setTimeout(processJobs, 1500);
  }
  const server = app.listen(config.PORT, '127.0.0.1', () => {
    console.info('Local demo only', config.APP_ORIGIN);
    console.info('Temporary demo password', password);
    void processJobs();
  });
  const close = async () => {
    if (stop) return;
    stop = true;
    server.close();
    server.closeAllConnections();
    await mongoose.disconnect();
    await replica.stop();
    process.exit(0);
  };
  process.once('SIGINT', () => void close());
  process.once('SIGTERM', () => void close());
  server.once('error', () => {
    console.error('Demo API could not bind to loopback.');
    void close();
  });
} catch (error) {
  await mongoose.disconnect();
  await replica.stop();
  throw error;
}
