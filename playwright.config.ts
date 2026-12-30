import { readFileSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';
// Next bakes API rewrites into a release build. Never point fixtures at the local coach's DB.
if (process.env.E2E_PRODUCTION === '1') {
  const { rewrites } = JSON.parse(readFileSync('apps/web/.next/routes-manifest.json', 'utf8'));
  const api = rewrites.afterFiles.find((rule: { source: string }) => rule.source === '/api/:path*');
  if (api?.destination !== 'http://127.0.0.1:4001/api/:path*')
    throw new Error(
      'Build with API_INTERNAL_URL=http://127.0.0.1:4001 before running release tests.',
    );
}
export default defineConfig({
  testDir: './tests/e2e',
  expect: { timeout: 15000 },
  fullyParallel: false,
  workers: 1,
  timeout: 60000,
  use: {
    baseURL: 'http://localhost:3001',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    ...(process.env.CHROMIUM_PATH
      ? { launchOptions: { executablePath: process.env.CHROMIUM_PATH } }
      : {}),
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: [
    {
      command: 'npx tsx tests/e2e-server.ts',
      url: 'http://127.0.0.1:4001/health',
      reuseExistingServer: false,
      timeout: 120000,
    },
    {
      command:
        process.env.E2E_PRODUCTION === '1'
          ? 'npm run start -w @zfr/web -- --hostname 127.0.0.1 --port 3001'
          : 'npm run dev -w @zfr/web -- --hostname 127.0.0.1 --port 3001',
      url: 'http://localhost:3001/login',
      env: { API_INTERNAL_URL: 'http://127.0.0.1:4001' },
      reuseExistingServer: false,
      timeout: 120000,
    },
  ],
});
