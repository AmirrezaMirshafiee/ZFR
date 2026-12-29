'use client';
import { clearWorkout } from '@/lib/offline';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Provider } from 'react-redux';
import { setupListeners } from '@reduxjs/toolkit/query';
import { persistStore } from 'redux-persist';
import { Toaster, toast } from 'sonner';
import { CircleCheck, TriangleAlert, CircleAlert, Info, X } from 'lucide-react';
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
    const offline = () =>
      toast.warning('ارتباط اینترنت قطع شد.', { id: 'connection', duration: Infinity });
    const online = () => toast.success('ارتباط دوباره برقرار شد.', { id: 'connection' });
    window.addEventListener('offline', offline);
    window.addEventListener('online', online);
    window.addEventListener('zfr:expired', expired);
    window.addEventListener('pageshow', restore);
    if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production')
      void navigator.serviceWorker.register('/sw.js').catch(() => {});
    return () => {
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', online);
      window.removeEventListener('zfr:expired', expired);
      cleanup();
      channel?.close();
      window.removeEventListener('pageshow', restore);
    };
  }, [store]);
  return (
    <Toaster
      theme={theme}
      dir="rtl"
      position="top-center"
      closeButton
      visibleToasts={3}
      offset={20}
      mobileOffset={14}
      duration={4200}
      containerAriaLabel="پیام‌های سیستم"
      className="zfr-notices"
      icons={{
        success: <CircleCheck size={19} />,
        error: <CircleAlert size={19} />,
        warning: <TriangleAlert size={19} />,
        info: <Info size={19} />,
        close: <X size={15} />,
      }}
      toastOptions={{ classNames: { toast: 'zfr-toast' }, closeButtonAriaLabel: 'بستن پیام' }}
    />
  );
}
export function Providers({ children, theme }: { children: ReactNode; theme: Theme }) {
  const [store] = useState(() => makeStore(theme));
  // The bell can populate the cache before a streamed page hydrates.
  // All server-rendered boundaries must start from the same empty query cache.
  const [serverState] = useState(() => store.getState());
  const persistor = useRef<ReturnType<typeof persistStore> | null>(null);
  useEffect(() => {
    // The store belongs to this provider. Start persistence once, even in Strict Mode.
    persistor.current ??= persistStore(store);
  }, [store]);
  return (
    <Provider store={store} serverState={serverState}>
      <BrowserSettings store={store} />
      {children}
    </Provider>
  );
}
