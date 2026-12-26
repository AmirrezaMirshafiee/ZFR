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
const server = createApp(config).listen(4001, '127.0.0.1');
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
