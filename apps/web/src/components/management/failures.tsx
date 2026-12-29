'use client';
import { messageLabels } from '@zfr/shared';
import { panelApi, resource } from '@/store/data';
import { ListControls, Pagination, useList } from '../ui/list-controls';
import { LoadState } from '../training/common';
export function Failures() {
  const list = useList('failed-deliveries');
  const result = resource(panelApi.useFailuresQuery(list.params));
  const data = result.data;
  return (
    <details className="card failed-log">
      <summary>
        ارسال‌های ناموفق {data ? '(' + data.total.toLocaleString('fa-IR') + ')' : ''}
      </summary>
      <p className="muted">
        این پیام‌ها به مقصد نرسیده‌اند یا وضعیت تحویلشان مشخص نیست. پیش از ارسال دوباره، گزارش سرویس
        را بررسی کنید.
      </p>
      <ListControls
        list={list}
        label="فیلتر ارسال‌های ناموفق"
        placeholder="نام گیرنده…"
        busy={result.loading}
        filters={[
          {
            name: 'channel',
            label: 'روش ارسال',
            options: { all: 'همه', sms: 'پیامک', push: 'اعلان دستگاه' },
          },
        ]}
      />
      {!data ? (
        <LoadState error={result.error} reload={result.reload} />
      ) : data.items.length ? (
        data.items.map((d) => (
          <div className="recent-item" key={d.id}>
            <span>
              {d.name} · {d.channel === 'sms' ? 'پیامک' : 'اعلان دستگاه'} ·{' '}
              {d.type === 'sms.test'
                ? 'پیامک آزمایشی'
                : messageLabels[d.type as keyof typeof messageLabels] || 'اعلان حساب'}{' '}
              · {d.reason}
            </span>
            <small>
              {d.attempts.toLocaleString('fa-IR')} تلاش ·{' '}
              {new Date(d.updatedAt).toLocaleString('fa-IR', { timeZone: 'Asia/Tehran' })}
            </small>
          </div>
        ))
      ) : (
        <p>ارسال ناموفق ثبت نشده است.</p>
      )}
      <Pagination data={data} busy={result.loading} list={list} />
    </details>
  );
}
