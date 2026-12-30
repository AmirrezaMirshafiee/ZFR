// Disposable, loopback-only studio for manual acceptance. Never read a real DB URI,
// OTP or storage credentials from the environment, even if a .env file is present.
import { randomBytes } from 'node:crypto';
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
    ['نگار نمونه', 'آرمان نمونه', 'سام نمونه'].map((name, index) => ({
      role: 'student' as const,
      mobile: '0912000000' + (index + 2),
      name,
      passwordHash,
      mustChangePassword: false,
    })),
  );
  await StudentProfile.create(
    students.map((s) => ({
      userId: s._id,
      name: s.name,
      searchName: normalizeSearch(s.name!),
      type: 'online' as const,
    })),
  );
  await Preference.create(
    [coach, ...students].map((u) => ({ userId: u._id, sms: false, push: false })),
  );
  await Settings.create({ key: 'billing', revision: 1, defaultFee: 15_000_000 });
  await BillingPeriod.create(
    students.slice(0, 2).map((s) => ({ studentId: s._id, startDate: today, endDate })),
  );

  // Publish through the same authenticated routes the coach uses.
  const agent = request.agent(app);
  const login = await agent
    .post('/api/v1/auth/login')
    .set('Origin', config.APP_ORIGIN)
    .send({ mobile: coach.mobile, password })
    .expect(200);
  const post = (route: string, body: object) =>
    agent
      .post('/api/v1/programs' + route)
      .set('Origin', config.APP_ORIGIN)
      .set('X-ZFR-CSRF', login.body.csrfToken)
      .send(body);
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
  const draft = await post('', {
    studentId: String(students[0]!._id),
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
  }).expect(201);
  const next = '/' + draft.body.id;
  const ready = await post(next + '/ready', { revision: draft.body.revision }).expect(200);
  await post(next + '/publish', { revision: ready.body.revision }).expect(200);

  const jobs = trainingJobs(storage);
  let stop = false;
  async function processJobs() {
    if (stop) return;
    try {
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
