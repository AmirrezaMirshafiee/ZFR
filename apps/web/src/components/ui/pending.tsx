'use client';
import { useLinkStatus } from 'next/link';
import { useAppSelector } from '@/store';
import { LoaderCircle } from 'lucide-react';

export function LinkProgress() {
  const { pending } = useLinkStatus();
  return pending ? (
    <>
      <span className="route-progress" aria-hidden="true" />
      <LoaderCircle aria-hidden="true" size={16} className="spin pending-link" />
    </>
  ) : null;
}
export function QueryProgress() {
  const pending = useAppSelector((state) =>
    Object.values(state.panelApi.queries).some(
      (q) => q?.status === 'pending' && q.endpointName !== 'unread',
    ),
  );
  return pending ? <span className="route-progress retry-progress" aria-hidden="true" /> : null;
}
