'use client';
import { clearWorkout } from '../lib/offline';
import { useCallback } from 'react';
import { api, ApiError, type RequestOptions } from '../lib/api';
import { useAppDispatch } from './index';
import { changes, panelApi } from './data';
export const sessionChannel = 'zfr-session';
export const tabId =
  typeof window === 'undefined' ? '' : crypto.getRandomValues(new Uint32Array(4)).join('-');
function notifyOtherTabs() {
  if (typeof BroadcastChannel === 'undefined') return;
  const channel = new BroadcastChannel(sessionChannel);
  channel.postMessage(tabId);
  channel.close();
}
export function useCommand() {
  const dispatch = useAppDispatch();
  return useCallback(
    async function command<T = unknown>(path: string, options: RequestOptions = {}): Promise<T> {
      // Passwords, one-time codes, temporary credentials, uploads and signed URLs
      // must not enter query results, mutation metadata or Redux DevTools.
      if (
        path.startsWith('/auth/') ||
        path.startsWith('/files') ||
        path.includes('/progress') ||
        path.endsWith('/freezes') ||
        path.startsWith('/push/') ||
        path === '/settings' ||
        path === '/settings/studio' ||
        path === '/students' ||
        path.endsWith('/reset-password')
      ) {
        const result = await api<T>(path, options);
        if (path.startsWith('/auth/') && !path.endsWith('/request')) {
          clearWorkout();
          dispatch(panelApi.util.resetApiState());
          notifyOtherTabs();
        } else if (changes(path).length) dispatch(panelApi.util.invalidateTags(changes(path)));
        return result;
      }
      const result = await dispatch(
        panelApi.endpoints.write.initiate({ path, ...options }, { track: false }),
      );
      if (result.error) {
        const error = result.error;
        if ('status' in error)
          throw new ApiError(error.status, error.code, error.message, error.fields);
        throw new Error('عملیات انجام نشد. دوباره تلاش کنید.');
      }
      return result.data as T;
    },
    [dispatch],
  );
}
