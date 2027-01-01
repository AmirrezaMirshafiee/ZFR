import { seedExercises } from '../apps/api/src/modules/training/catalog';
import { PaymentModel } from '../apps/api/src/modules/billing/models';
import { generateVAPIDKeys } from 'web-push';
import { readFile } from 'node:fs/promises';
import {
  Version,
  BillingPeriod,
  AccessGrant,
  Notification,
} from '../apps/api/src/modules/training/models';
import { PrivateFile } from '../apps/api/src/core/models';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { createApp } from '../apps/api/src/app';
import { localTasks } from '../apps/api/src/core/jobs/local';
import type { FileStorage } from '../apps/api/src/modules/files/routes';
import { loadConfig } from '../apps/api/src/core/config';
import { connectDb } from '../apps/api/src/core/db';
import { User } from '../apps/api/src/core/models';
import { hashPassword } from '../apps/api/src/core/security';
import { StudentProfile } from '../apps/api/src/modules/students/models';
import { normalizeSearch, tehranDate, addDays } from '@zfr/shared';
const replica = await MongoMemoryReplSet.create({
  binary: {
    version: '8.2.2',
    ...(process.env.MONGOMS_SYSTEM_BINARY
      ? { systemBinary: process.env.MONGOMS_SYSTEM_BINARY }
      : {}),
  },
  replSet: { count: 1 },
});
const vapid = generateVAPIDKeys();
const config = loadConfig({
  VAPID_SUBJECT: 'https://example.test',
  VAPID_PUBLIC_KEY: vapid.publicKey,
  VAPID_PRIVATE_KEY: vapid.privateKey,
  NODE_ENV: 'test',
  MONGODB_URI: replica.getUri('zfr_e2e'),
  APP_ORIGIN: 'http://localhost:3001',
  PORT: '4001',
});
await connectDb(config.MONGODB_URI);
await seedExercises();
const passwordHash = await hashPassword('E2e-test-password-42');
const users = await User.create([
  ...['09120000008', '09120000009'].map((mobile) => ({
    mobile,
    name: 'آرمان رضایی',
    passwordHash,
    role: 'student',
    mustChangePassword: false,
  })),
  {
    mobile: '09120000006',
    name: 'شاگرد پرداخت دسکتاپ',
    passwordHash,
    role: 'student',
    mustChangePassword: false,
  },
  {
    mobile: '09120000007',
    name: 'شاگرد پرداخت موبایل',
    passwordHash,
    role: 'student',
    mustChangePassword: false,
  },
  {
    mobile: '09120000001',
    name: 'مربی آزمایشی',
    passwordHash,
    role: 'coach',
    mustChangePassword: false,
  },
  // Keep the empty home independent of the program builder's publications.
  {
    mobile: '09120000010',
    name: 'شاگرد بدون برنامه',
    passwordHash,
    role: 'student',
    mustChangePassword: false,
  },
  {
    mobile: '09120000002',
    name: 'شاگرد آزمایشی',
    passwordHash,
    role: 'student',
    mustChangePassword: false,
  },
  {
    mobile: '09120000003',
    name: 'شاگرد رمز موقت دسکتاپ',
    passwordHash,
    role: 'student',
    mustChangePassword: true,
  },
  {
    mobile: '09120000004',
    name: 'شاگرد رمز موقت موبایل',
    passwordHash,
    role: 'student',
    mustChangePassword: true,
  },
  ...['09120000013', '09120000014', '09120000015'].map((mobile, index) => ({
    mobile,
    role: 'student',
    passwordHash,
    mustChangePassword: false,
    name: ['شاگرد مرحله دسکتاپ', 'شاگرد مرحله موبایل', 'شاگرد مستقل'][index]!,
  })),
  {
    mobile: '09120000016',
    name: 'شاگرد تمدید استثنایی',
    role: 'student',
    passwordHash,
    mustChangePassword: false,
  },
]);
for (const u of users.filter((u) => u.role === 'coach'))
  await Notification.create({
    userId: u._id,
    type: 'payment.submitted',
    message: 'اعلان آزمایشی گزارش',
    dedupeKey: 'report:' + u._id,
  });
await PaymentModel.create({
  studentId: users[0]!._id,
  studentName: 'آرمان رضایی',
  amount: 4500000,
  amountDueSnapshot: 4500000,
  months: 1,
  method: 'cash',
  paidAt: tehranDate(),
  status: 'approved',
});
await StudentProfile.create(
  users
    .filter((user) => user.role === 'student')
    .map((user) => ({
      userId: user._id,
      name: user.name,
      searchName: normalizeSearch(user.name),
      type: 'in_person',
    })),
);
// The test server keeps all uploads in memory, separate from local and S3 storage.
const files = new Map<string, Buffer>();
const overdue = users.find((u) => u.mobile === '09120000016')!;
await PaymentModel.create({
  studentId: overdue._id,
  studentName: overdue.name,
  amount: 5_000_000,
  amountDueSnapshot: 15_000_000,
  months: 1,
  method: 'card',
  paidAt: tehranDate(),
  status: 'partial',
  reason: 'تسویه در دو مرحله',
});
await BillingPeriod.create({
  studentId: overdue._id,
  startDate: addDays(tehranDate(), -31),
  endDate: addDays(tehranDate(), -1),
  status: 'expired',
});
for (const student of users.filter((u) =>
  ['09120000006', '09120000007', '09120000016'].includes(u.mobile),
)) {
  const key = 'pdf/' + student._id + '.pdf',
    pdf = await readFile('output/pdf/training-preview.pdf');
  files.set(key, pdf);
  const file = await PrivateFile.create({
    key,
    kind: 'pdf',
    size: pdf.length,
    mime: 'application/pdf',
    ownerStudentId: student._id,
    uploadedBy: users.find((u) => u.role === 'coach')!._id,
  });
  await Version.create({
    assignmentId: new mongoose.Types.ObjectId(),
    studentId: student._id,
    studentName: student.name,
    coachName: 'مربی آزمایشی',
    number: 1,
    pdfFileId: file._id,
    pdfStatus: 'ready',
    snapshot: {
      title: 'برنامه آزمایشی عضویت',
      goal: 'تمرین قدرتی',
      studentId: String(student._id),
      startDate: '2026-01-01',
      endDate: '2099-12-31',
      days: [],
    },
  });
}
for (const student of users.filter((u) => ['09120000008', '09120000009'].includes(u.mobile))) {
  const today = tehranDate(),
    studentId = student._id,
    exerciseId = String(new mongoose.Types.ObjectId());
  const period = await BillingPeriod.create({
    studentId,
    startDate: addDays(today, -10),
    endDate: addDays(today, 18),
  });
  const item = {
    id: 'squat',
    exerciseId,
    nameSnapshot: 'اسکوات با هالتر',
    sets: 4,
    reps: '۸',
    weight: '۴۰ کیلوگرم',
    restSec: 90,
    tempo: '۳-۱-۱',
    note: 'زانو هم‌جهت با پنجه پا',
    mediaIds: [],
  };
  const version = await Version.create({
    studentId,
    assignmentId: new mongoose.Types.ObjectId(),
    number: 2,
    studentName: student.name,
    coachName: 'ارسلان ظفر',
    guides: {
      [exerciseId]: {
        instructions: 'هالتر را روی شانه نگه دارید.',
        mistakes: 'بلند شدن پاشنه',
        videoUrl: 'https://example.test/guide',
        equipment: 'هالتر',
        primaryMuscle: 'پا',
      },
    },
    snapshot: {
      studentId: String(studentId),
      title: 'قدرت و استقامت',
      goal: 'افزایش قدرت پایین‌تنه',
      startDate: addDays(today, -4),
      endDate: addDays(today, 20),
      days: [
        {
          id: 'one',
          title: 'بازیابی فعال',
          date: addDays(today, -1),
          isRest: true,
          note: '',
          items: [],
          blocks: [],
        },
        {
          id: 'two',
          title: 'پایین‌تنه و هوازی',
          date: today,
          isRest: false,
          note: 'قبل از شروع، ۵ دقیقه گرم کنید.',
          items: [item],
          blocks: [
            {
              format: 'amrap',
              title: 'تمرین ترکیبی',
              durationSec: 720,
              id: 'block',
              items: [
                {
                  ...item,
                  id: 'burpee',
                  exerciseId: null,
                  nameSnapshot: 'برپی',
                  sets: 1,
                  reps: '۱۰',
                  weight: '',
                  tempo: '',
                  restSec: 0,
                  note: '',
                },
              ],
              note: '',
            },
          ],
        },
      ],
    },
  });
  await AccessGrant.create({ studentId, versionId: version._id, billingPeriodId: period._id });
  await Notification.create({
    userId: studentId,
    type: 'program.published',
    dedupeKey: 'portal:' + studentId,
    message: 'نسخه دوم برنامه تمرینی شما منتشر شد.',
  });
}
for (const u of users.filter((u) =>
  ['09120000013', '09120000014', '09120000015'].includes(u.mobile),
)) {
  await BillingPeriod.create({
    studentId: u._id,
    startDate: addDays(tehranDate(), -1),
    endDate: addDays(tehranDate(), 28),
  });
}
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
    throw Error('Use authorized test content');
  },
};
const tasks = localTasks(storage);
const server = createApp(config, { storage, localStatus: tasks.status }).listen(
  4001,
  '127.0.0.1',
  tasks.start,
);
async function close() {
  server.close();
  await tasks.stop();
  await mongoose.disconnect();
  await replica.stop();
  process.exit(0);
}
process.on('SIGINT', () => {
  void close();
});
process.on('SIGTERM', () => {
  void close();
});
