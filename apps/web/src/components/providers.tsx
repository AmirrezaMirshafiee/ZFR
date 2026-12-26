'use client';
import { useEffect } from 'react';
import { Toaster } from 'sonner';
export function Providers() {
  useEffect(() => {
    if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production')
      void navigator.serviceWorker.register('/sw.js').catch(() => {});
  }, []);
  return <Toaster dir="rtl" position="top-center" richColors />;
}
