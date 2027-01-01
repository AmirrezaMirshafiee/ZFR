import mongoose from 'mongoose';
import { createApp } from './app.js';
import { loadConfig } from './core/config.js';
import { connectDb } from './core/db.js';
import { assertLocalPreview, localTasks } from './core/jobs/local.js';
import { createStorage } from './modules/files/storage.js';
const config = loadConfig();
const preview = process.argv.includes('--local-tasks');
if (preview) assertLocalPreview(config);
await connectDb(config.MONGODB_URI);
const storage = createStorage(config);
const tasks = preview ? localTasks(storage) : undefined;
const server = createApp(config, { storage, localStatus: tasks?.status }).listen(
  config.PORT,
  '127.0.0.1',
  () => {
    tasks?.start();
    console.info(`ZFR API listening on ${config.PORT}${tasks ? ' (local tasks only)' : ''}`);
  },
);
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.on(signal, () => {
    server.close(async () => {
      await tasks?.stop();
      await mongoose.disconnect();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  });
