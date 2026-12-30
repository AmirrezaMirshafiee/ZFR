import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Start a fresh temporary replica set per device so one coach can exercise every
// flow without sharing OTP/login counters, unread state, or payment history.
const cli = fileURLToPath(import.meta.resolve('@playwright/test/cli'));
const args = process.argv.slice(2);
const runs = args.some(
  (a) =>
    a === '--project' || a.startsWith('--project=') || ['--ui', '--list', '--help'].includes(a),
)
  ? [[]]
  : [['--project=desktop'], ['--project=mobile']];
for (const project of runs) {
  const run = spawnSync(process.execPath, [cli, 'test', ...project, ...args], { stdio: 'inherit' });
  if (run.error) throw run.error;
  if (run.status !== 0) process.exit(run.status ?? 1);
}
