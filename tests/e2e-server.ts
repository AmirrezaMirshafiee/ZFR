import { readFile } from 'node:fs/promises';
import { Version } from '../apps/api/src/modules/training/models';
import { PrivateFile } from '../apps/api/src/core/models';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { createApp } from '../apps/api/src/app';
import { loadConfig } from '../apps/api/src/core/config';
import { connectDb } from '../apps/api/src/core/db';
import { User } from '../apps/api/src/core/models';
import { hashPassword } from '../apps/api/src/core/security';
import { StudentProfile } from '../apps/api/src/modules/students/models';
import { normalizeSearch } from '@zfr/shared';
const replica = await MongoMemoryReplSet.create({
  binary: {
    version: '8.2.2',
    ...(process.env.MONGOMS_SYSTEM_BINARY
      ? { systemBinary: process.env.MONGOMS_SYSTEM_BINARY }
      : {}),
  },
  replSet: { count: 1 },
});
const config = loadConfig({
  NODE_ENV: 'test',
  MONGODB_URI: replica.getUri('zfr_e2e'),
  APP_ORIGIN: 'http://localhost:3001',
  PORT: '4001',
});
await connectDb(config.MONGODB_URI);
const passwordHash = await hashPassword('E2e-test-password-42');
const users = await User.create([
  {
    mobile: '09120000005',
    name: 'مربی پرداخت',
    passwordHash,
    role: 'coach',
    mustChangePassword: false,
  },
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
]);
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
for (const student of users.filter((u) => ['09120000006', '09120000007'].includes(u.mobile))) {
  const key = 'pdf/' + student._id + '.pdf',
    pdf = await readFile('output/pdf/training-preview.pdf');
  files.set(key, pdf);
  const file = await PrivateFile.create({
    key,
    kind: 'pdf',
    size: pdf.length,
    mime: 'application/pdf',
    ownerStudentId: student._id,
    uploadedBy: users[0]!._id,
  });
  await Version.create({
    assignmentId: new mongoose.Types.ObjectId(),
    studentId: student._id,
    studentName: student.name,
    coachName: 'مربی پرداخت',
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
const server = createApp(config, {
  storage: {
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
  },
}).listen(4001, '127.0.0.1');
async function close() {
  server.close();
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
