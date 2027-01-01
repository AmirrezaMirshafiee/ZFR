import { progressRouter } from './modules/progress/routes.js';
import { workoutsRouter } from './modules/training/workouts.js';
import { operations, reportFailure } from './core/operations.js';
import type { LocalStatus } from './core/jobs/local.js';
import { withPanelNotifications } from './modules/notifications/notify.js';
import { centerRouter } from './modules/notifications/center.js';
import { reportsRouter } from './modules/reports/routes.js';
import { studioRouter } from './modules/settings/studio.js';
import { pushRouter } from './modules/notifications/push.js';
import { freezeRouter } from './modules/billing/freeze.js';
import { billingRouter } from './modules/billing/routes.js';
import {
  trainingRouter,
  studentTrainingRouter,
  notificationRouter,
} from './modules/training/routes.js';
import express from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import type { Config } from './core/config.js';
import { AppError, errorHandler } from './core/errors.js';
import {
  authenticate,
  passwordChanged,
  requirePermission,
  requireRole,
  originGuard,
  principal,
} from './core/security.js';
import { authRouter } from './modules/auth/routes.js';
import { fileRouter, type FileStorage } from './modules/files/routes.js';
import { createSmsAdapter, type SmsAdapter } from './modules/notifications/sms.js';
import { createStorage } from './modules/files/storage.js';
import { studentsRouter, selfProfileRouter } from './modules/students/routes.js';

export function createApp(
  config: Config,
  overrides: { sms?: SmsAdapter; storage?: FileStorage; localStatus?: LocalStatus } = {},
) {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use((_req, res, next) => {
    res.once('finish', () => {
      if (res.statusCode === 500) void reportFailure('api').catch(() => undefined);
    });
    next();
  });
  app.use(
    pinoHttp({
      level: config.NODE_ENV === 'test' ? 'silent' : 'info',
      genReqId: () => randomUUID(),
      serializers: {
        req: (req) => ({ id: req.id, method: req.method, url: req.url?.split('?')[0] }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
    }),
  );
  app.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store').set('X-Robots-Tag', 'noindex, nofollow, noarchive');
    next();
  });
  app.get(['/health', '/api/health'], async (_req, res) => {
    try {
      await mongoose.connection.db!.admin().ping();
      res.json({ status: 'ok', database: 'up' });
    } catch {
      res.status(503).json({ status: 'degraded', database: 'down' });
    }
  });
  app.use(originGuard(config));
  app.use(express.json({ limit: '512kb' }));
  app.use(cookieParser());
  app.use('/api/v1/auth', authRouter(config, overrides.sms ?? createSmsAdapter(config)));
  app.use('/api/v1', authenticate, passwordChanged);
  if (overrides.localStatus) app.use('/api/v1', (_req, _res, next) => withPanelNotifications(next));
  app.get('/api/v1/settings/operations', requireRole('coach'), async (_req, res) => {
    res.json(await operations(config, overrides.localStatus));
  });
  app.use('/api/v1', pushRouter(config));
  app.use('/api/v1/reports', reportsRouter());
  app.use('/api/v1/settings', studioRouter(config));
  app.use('/api/v1', freezeRouter());
  app.use('/api/v1', billingRouter());
  const storage = overrides.storage ?? createStorage(config);
  app.use('/api/v1', progressRouter(storage));
  app.use('/api/v1', workoutsRouter());
  app.use('/api/v1', trainingRouter());
  app.use('/api/v1/me', studentTrainingRouter());
  app.use('/api/v1/notifications', centerRouter(), notificationRouter());
  app.use('/api/v1/files', fileRouter(storage));
  app.use('/api/v1/students', studentsRouter());
  app.use('/api/v1/me/profile', selfProfileRouter());
  app.get('/api/v1/coach/overview', requirePermission('dashboard:read'), (req, res) =>
    res.json({ user: principal(req).user, phase: 'foundation' }),
  );
  app.get('/api/v1/me/overview', requireRole('student'), (req, res) =>
    res.json({ user: principal(req).user, phase: 'foundation' }),
  );
  app.use((_req, _res) => {
    throw new AppError(404, 'NOT_FOUND', 'این مسیر پیدا نشد.');
  });
  app.use(errorHandler);
  return app;
}
