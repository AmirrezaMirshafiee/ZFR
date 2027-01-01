import { tehranDate } from '@zfr/shared';
import { finishDueFreezes } from '../../modules/billing/freeze.js';
import type { FileStorage } from '../../modules/files/routes.js';
import { withPanelNotifications } from '../../modules/notifications/notify.js';
import { trainingJobs } from '../../modules/training/jobs.js';
import type { Config } from '../config.js';
import { dispatchLocal } from './outbox.js';

// The persistent preview must use the same local files and direct loopback
// connection as the API. Do not start a second Agenda scheduler or load jobs
// persisted by a full worker.
export function assertLocalPreview(config: Config) {
  const uri = new URL(config.MONGODB_URI);
  if (
    config.NODE_ENV !== 'development' ||
    config.FILE_STORAGE !== 'local' ||
    !['localhost', '127.0.0.1', '[::1]'].includes(new URL(config.APP_ORIGIN).hostname) ||
    uri.protocol !== 'mongodb:' ||
    !['127.0.0.1', '[::1]'].includes(uri.hostname) ||
    uri.searchParams.get('directConnection') !== 'true' ||
    !/^\/[a-zA-Z0-9_-]+$/.test(uri.pathname)
  )
    throw Error('LOCAL_PREVIEW_REQUIRES_LOOPBACK_DATABASE_AND_LOCAL_FILES');
}

export type LocalStatus = {
  dispatch: Date | null;
  resume: Date | null;
  dispatchFailed: boolean;
  resumeFailed: boolean;
};

// One timer per task. A slow PDF cannot postpone the midnight membership check.
// Schedule the next tick only after the previous invocation has settled.
export function localTasks(storage: FileStorage) {
  const jobs = trainingJobs(storage);
  const status: LocalStatus = {
    dispatch: null,
    resume: null,
    dispatchFailed: false,
    resumeFailed: false,
  };
  let running = false;
  const timers = new Set<NodeJS.Timeout>();
  const pending = new Set<Promise<void>>();
  function schedule(name: 'resume' | 'dispatch', delay: number, run: () => Promise<unknown>) {
    const tick = () => {
      if (!running) return;
      const task = withPanelNotifications(run)
        .then(() => {
          status[name] = new Date();
          status[name === 'resume' ? 'resumeFailed' : 'dispatchFailed'] = false;
        })
        .catch(() => {
          status[name === 'resume' ? 'resumeFailed' : 'dispatchFailed'] = true;
          console.warn('Local task failed', name);
        })
        .finally(() => {
          pending.delete(task);
          if (!running) return;
          const timer = setTimeout(() => {
            timers.delete(timer);
            tick();
          }, delay);
          timers.add(timer);
        });
      pending.add(task);
    };
    tick();
  }
  return {
    status,
    start() {
      if (running) return;
      running = true;
      schedule('resume', 60_000, () => finishDueFreezes(tehranDate()));
      schedule('dispatch', 2500, () => dispatchLocal(jobs));
    },
    async stop() {
      running = false;
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
      await Promise.all(pending);
    },
  };
}
