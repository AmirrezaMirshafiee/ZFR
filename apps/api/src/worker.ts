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
agenda.define(
  'outbox.dispatch',
  async () => {
    await dispatchNext(sms, new Date(), trainingJobs(createStorage(config)));
  },
  { concurrency: 1, lockLifetime: 120000 },
);
await agenda.start();
await agenda.every('10 seconds', 'outbox.dispatch');
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.on(signal, () => {
    void agenda
      .stop()
      .then(() => mongoose.disconnect())
      .then(() => process.exit(0));
  });
