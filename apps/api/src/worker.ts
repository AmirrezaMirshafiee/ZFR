import { createPushSender } from './modules/notifications/push.js';
import { scheduleReminders } from './modules/billing/reminders.js';
import { TIME_ZONE } from '@zfr/shared';
import { Agenda } from 'agenda';
import { MongoBackend } from '@agendajs/mongo-backend';
import mongoose from 'mongoose';
import { loadConfig } from './core/config.js';
import { connectDb } from './core/db.js';
import { dispatchNext } from './core/jobs/outbox.js';
import { createSmsAdapter } from './modules/notifications/sms.js';
import { trainingJobs } from './modules/training/jobs.js';
import { createStorage } from './modules/files/storage.js';
const config = loadConfig();
await connectDb(config.MONGODB_URI);
const agenda = new Agenda({
  backend: new MongoBackend({ address: config.MONGODB_URI, collection: 'agendaJobs' }),
  processEvery: '10 seconds',
});
const sms = createSmsAdapter(config);
const push = createPushSender(config);
agenda.define(
  'outbox.dispatch',
  async () => {
    await dispatchNext(sms, new Date(), trainingJobs(createStorage(config)), push);
  },
  { concurrency: 1, lockLifetime: 120000 },
);
agenda.define(
  'billing.reminders',
  async () => {
    await scheduleReminders();
  },
  { concurrency: 1 },
);
await agenda.start();
await agenda.every('0 9 * * *', 'billing.reminders', undefined, {
  timezone: TIME_ZONE,
  skipImmediate: true,
});
await agenda.every('10 seconds', 'outbox.dispatch');
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.on(signal, () => {
    void agenda
      .stop()
      .then(() => mongoose.disconnect())
      .then(() => process.exit(0));
  });
