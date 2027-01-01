import { checkSmsReports } from './modules/notifications/delivery.js';
import { configuredSmsSender } from './modules/settings/studio.js';
import { monitored } from './core/operations.js';
import { makeBackup } from './core/backup.js';
import { createPushSender } from './modules/notifications/push.js';
import { finishDueFreezes } from './modules/billing/freeze.js';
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
const sms = createSmsAdapter(config, configuredSmsSender);
const push = createPushSender(config);
agenda.define(
  'outbox.dispatch',
  async () => {
    await monitored('dispatch', () =>
      dispatchNext(sms, new Date(), trainingJobs(createStorage(config)), push),
    );
  },
  { concurrency: 1, lockLifetime: 120000 },
);
agenda.define(
  'billing.reminders',
  async () => {
    await monitored('reminders', () => scheduleReminders());
  },
  { concurrency: 1 },
);
agenda.define(
  'backup.nightly',
  async () => {
    if (config.BACKUP_DIR)
      await monitored('backup', () => makeBackup(config, createStorage(config)));
  },
  { concurrency: 1, lockLifetime: 3600000 },
);
agenda.define(
  'sms.reports',
  async () => {
    await monitored('reports', () => checkSmsReports(sms));
  },
  { concurrency: 1, lockLifetime: 120000 },
);
agenda.define(
  'billing.resume',
  async () => {
    await monitored('resume', () => finishDueFreezes());
  },
  { concurrency: 1 },
);
await agenda.start();
await agenda.every('1 minute', 'billing.resume');
if (sms.available && sms.blockedIds) await agenda.every('1 minute', 'sms.reports');
if (config.BACKUP_DIR)
  await agenda.every('0 2 * * *', 'backup.nightly', undefined, {
    timezone: TIME_ZONE,
    skipImmediate: true,
  });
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
