'use client';
import { clearWorkout } from '@/lib/offline';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Provider } from 'react-redux';
import { setupListeners } from '@reduxjs/toolkit/query';
import { persistStore } from 'redux-persist';
import { Toaster } from 'sonner';
import { makeStore, useAppSelector, type Store } from '@/store';
import { panelApi } from '@/store/data';
import { sessionChannel, tabId } from '@/store/commands';
import type { Theme } from '@/lib/theme';

function BrowserSettings({ store }: { store: Store }) {
  const theme = useAppSelector((s) => s.preferences.theme);
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  useEffect(() => {
    if (window.location.pathname.startsWith('/login')) clearWorkout();
    const cleanup = setupListeners(store.dispatch);
    const channel =
      typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(sessionChannel) : null;
    const reset = () => {
      store.dispatch(panelApi.util.resetApiState());
      window.location.reload();
    };
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) reset();
    };
    if (channel)
      channel.onmessage = (event) => {
        if (event.data !== tabId) reset();
      };
    const expired = () => {
      clearWorkout();
      store.dispatch(panelApi.util.resetApiState());
      window.location.replace('/login');
    };
    window.addEventListener('zfr:expired', expired);
    window.addEventListener('pageshow', restore);
    if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production')
      void navigator.serviceWorker.register('/sw.js').catch(() => {});
    return () => {
      window.removeEventListener('zfr:expired', expired);
      cleanup();
      channel?.close();
      window.removeEventListener('pageshow', restore);
    };
  }, [store]);
  return <Toaster theme={theme} dir="rtl" position="top-center" richColors />;
}
export function Providers({ children, theme }: { children: ReactNode; theme: Theme }) {
  const [store] = useState(() => makeStore(theme));
  const persistor = useRef<ReturnType<typeof persistStore> | null>(null);
  useEffect(() => {
    // The store belongs to this provider. Start persistence once, even in Strict Mode.
    persistor.current ??= persistStore(store);
  }, [store]);
  return (
    <Provider store={store}>
      <BrowserSettings store={store} />
      {children}
    </Provider>
  );
}
