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
export type LoadingShape = 'list' | 'dashboard' | 'form' | 'image' | 'detail';
export function Skeleton({ shape = 'list' }: { shape?: LoadingShape }) {
  const row = (
    <div className="loading-entry">
      <i />
      <div>
        <i />
        <i />
      </div>
      <i />
    </div>
  );
  return (
    <div
      className={'zfr-loader loading-' + shape}
      role="status"
      aria-busy="true"
      aria-label="در حال بارگذاری"
    >
      {shape === 'dashboard' && (
        <div className="loading-metrics">
          {[0, 1, 2, 3].map((key) => (
            <div key={key}>
              <i />
              <i />
            </div>
          ))}
        </div>
      )}
      {shape === 'form' ? (
        <div className="loading-fields">
          <i />
          <i />
          <i />
        </div>
      ) : shape === 'image' || shape === 'detail' ? (
        <i />
      ) : (
        <>
          {row}
          {row}
          {row}
        </>
      )}
      <span className="sr-only">در حال بارگذاری…</span>
    </div>
  );
}
export function PanelLoading() {
  return (
    <div className="panel-loading">
      <span className="route-progress" aria-hidden="true" />
      <div className="loading-sign">
        <Dumbbell aria-hidden="true" />
        در حال آماده‌سازی صفحه…
      </div>
      <Skeleton shape="dashboard" />
    </div>
  );
}
