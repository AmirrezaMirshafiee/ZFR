import mongoose from 'mongoose';
import { createApp } from './app.js';
import { loadConfig } from './core/config.js';
import { connectDb } from './core/db.js';
const config = loadConfig();
await connectDb(config.MONGODB_URI);
const server = createApp(config).listen(config.PORT, '127.0.0.1', () =>
  console.info(`ZFR API listening on ${config.PORT}`),
);
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.on(signal, () => {
    server.close(() => {
      void mongoose.disconnect().then(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10000).unref();
  });
