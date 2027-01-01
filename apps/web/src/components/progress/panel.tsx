'use client';
import { useState } from 'react';
import { Images, Ruler, Trophy, RefreshCw } from 'lucide-react';
import { resource, panelApi } from '@/store/data';
import { LoadState } from '../training/common';
import { Button } from '../ui/button';
import { Measurements } from './measurements';
import { Photos } from './photos';
import { Records } from './records';

const sections = [
  ['اندازه‌ها', Ruler],
  ['عکس‌ها', Images],
  ['رکوردها', Trophy],
] as const;
export function ProgressPanel({
  studentId,
  self,
  archived,
  csrfToken,
}: {
  studentId: string;
  self: boolean;
  archived: boolean;
  csrfToken: string;
}) {
  const [index, setIndex] = useState(0);
  const path = (self ? '/me' : '/students/' + studentId) + '/progress';
  const body = resource(
    panelApi.useBodyProgressQuery(path, {
      skip: index === 2,
      refetchOnMountOrArgChange: true,
      refetchOnFocus: true,
      pollingInterval: !self && index === 1 ? 15000 : 0,
    }),
  );
  const records = resource(
    panelApi.usePersonalRecordsQuery(path, {
      skip: index !== 2,
      refetchOnMountOrArgChange: true,
      refetchOnFocus: true,
    }),
  );
  const current = index === 2 ? records : body;
  const scope = { path, self, archived, csrfToken, reload: body.reload };
  return (
    <section className="pg-stack" aria-label="روند پیشرفت">
      <div className="pg-row pg-bar">
        <div role="group" aria-label="بخش‌های پیشرفت">
          {sections.map(([title, Icon], i) => (
            <button
              key={title}
              type="button"
              aria-pressed={i === index}
              onClick={() => setIndex(i)}
            >
              <Icon size={17} />
              {title}
            </button>
          ))}
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label="تازه‌سازی پیشرفت"
          disabled={current.loading}
          onClick={current.reload}
        >
          <RefreshCw size={17} className={current.loading ? 'spin' : ''} />
        </Button>
      </div>
      {archived && <p className="muted">پرونده آرشیو شده و فقط قابل مشاهده است.</p>}
      {index === 2 && records.data ? (
        <Records data={records.data} />
      ) : index !== 2 && body.data ? (
        index === 0 ? (
          <Measurements scope={scope} items={body.data.items} />
        ) : (
          <Photos scope={scope} photos={body.data.photos} />
        )
      ) : (
        <LoadState error={current.error} reload={current.reload} shape="dashboard" />
      )}
    </section>
  );
}
