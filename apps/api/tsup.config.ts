import { defineConfig } from 'tsup';
export default defineConfig({
  entry: ['src/server.ts', 'src/worker.ts'],
  format: ['esm'],
  platform: 'node',
  target: 'node24',
  noExternal: ['@zfr/shared'],
  clean: true,
  sourcemap: true,
});
