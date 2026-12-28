import { afterEach, expect, it, vi } from 'vitest';
import { makeStore, setList, setTheme } from './index';
import { panelApi, url } from './data';
import { persistStore } from 'redux-persist';

afterEach(() => {
  vi.unstubAllGlobals();
});

it('deduplicates subscribers, keeps a warm cache and refetches only changed tags', async () => {
  const store = makeStore();
  const calls: string[] = [];
  vi.stubGlobal('fetch', async (path: string, options: RequestInit) => {
    calls.push(options.method + ' ' + path);
    return Response.json({ page: 1, pages: 1, total: 0, items: [] });
  });
  const a = store.dispatch(panelApi.endpoints.exercises.initiate({ q: 'x' }));
  const b = store.dispatch(panelApi.endpoints.exercises.initiate({ q: 'x' }));
  const c = store.dispatch(panelApi.endpoints.programs.initiate({}));
  await Promise.all([a, b, c]);
  a.unsubscribe();
  b.unsubscribe();
  const d = store.dispatch(panelApi.endpoints.exercises.initiate({ q: 'x' }));
  await d;
  expect(calls).toHaveLength(2);
  await store.dispatch(
    panelApi.endpoints.write.initiate({ path: '/exercises', method: 'POST' }, { track: false }),
  );
  await vi.waitFor(() => expect(calls).toHaveLength(4));
  expect(calls.filter((s) => s === 'GET /api/v1/exercises?q=x')).toHaveLength(2);
  expect(calls.filter((s) => s === 'GET /api/v1/programs')).toHaveLength(1);
  c.unsubscribe();
  d.unsubscribe();
  store.dispatch(panelApi.util.resetApiState());
});
it('isolates stores and clears lists and cached data without resetting the theme', async () => {
  const a = makeStore('dark'),
    b = makeStore();
  a.dispatch(setList({ key: 'students', params: { q: 'private' } }));
  await a.dispatch(
    panelApi.util.upsertQueryData('notifications', {}, { page: 1, pages: 0, total: 0, items: [] }),
  );
  expect(Object.keys(a.getState().panelApi.queries)).toHaveLength(1);
  expect(b.getState().panelApi.queries).toEqual({});
  expect(b.getState().lists).toEqual({});
  a.dispatch(panelApi.util.resetApiState());
  expect(a.getState().panelApi.queries).toEqual({});
  expect(a.getState().lists).toEqual({});
  expect(a.getState().preferences.theme).toBe('dark');
});
it('persists and restores only the validated theme', async () => {
  vi.stubGlobal('document', { cookie: 'zfr_theme=dark' });
  vi.stubGlobal('location', { protocol: 'https:' });
  const store = makeStore();
  const persistor = persistStore(store);
  await vi.waitFor(() => expect(store.getState().preferences.theme).toBe('dark'));
  store.dispatch(setList({ key: 'notes', params: { q: 'private' } }));
  store.dispatch(setTheme('light'));
  await persistor.flush();
  expect(document.cookie).toMatch(/^zfr_theme=light; Path=.*; Secure$/);
  expect(document.cookie).not.toContain('private');
  persistor.pause();
});
it('encodes literal searches and ignores only filter defaults', () => {
  expect(url('/programs', { state: 'all', q: 'all', page: 1 })).toEqual({
    path: '/programs?page=1&q=all',
  });
  expect(url('/exercises', { q: 'x&sort=name' }).path).toBe('/exercises?q=x%26sort%3Dname');
});
