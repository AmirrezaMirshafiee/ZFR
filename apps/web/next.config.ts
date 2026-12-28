import type { NextConfig } from 'next';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';

// Only this server-side web setting is shared with the root .env.
// Do not load the API's PORT or NODE_ENV into the Next.js process.
const rootEnv = resolve(import.meta.dirname, '../../.env');
if (!process.env.API_INTERNAL_URL && existsSync(rootEnv)) {
  const value = parseEnv(readFileSync(rootEnv, 'utf8')).API_INTERNAL_URL;
  if (value) process.env.API_INTERNAL_URL = value;
}
if (!process.env.SITE_URL && existsSync(rootEnv)) {
  const value = parseEnv(readFileSync(rootEnv, 'utf8')).SITE_URL;
  if (value) process.env.SITE_URL = value;
}
const config: NextConfig = {
  poweredByHeader: false,
  devIndicators: false,
  transpilePackages: ['@zfr/shared'],
  async rewrites() {
    return [
      {
        source: '/api/:path*',
        destination: `${process.env.API_INTERNAL_URL || 'http://127.0.0.1:4000'}/api/:path*`,
      },
    ];
  },
  async headers() {
    return [{ source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache' }] }];
  },
};
export default config;
