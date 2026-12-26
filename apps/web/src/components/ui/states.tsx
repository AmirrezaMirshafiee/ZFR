import { Dumbbell } from 'lucide-react';
import type { ReactNode } from 'react';
export function EmptyState({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="empty-state">
      <span className="icon-tile">
        <Dumbbell size={26} />
      </span>
      <h2>{title}</h2>
      <p className="muted">{children}</p>
    </div>
  );
}
export function Skeleton() {
  return (
    <div className="skeleton-group" role="status" aria-label="در حال بارگذاری">
      <div className="skeleton" />
      <div className="skeleton" />
      <div className="skeleton" />
      <span className="sr-only">در حال بارگذاری…</span>
    </div>
  );
}
