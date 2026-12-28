'use client';
import Link from 'next/link';

import { tehranDate, addDays, formatPersianDate } from '@zfr/shared';
import { Button } from '../ui/button';
import { panelApi, resource } from '@/store/data';
import { ListControls, Pagination, useList, statusFilter, pdfFilter } from '../ui/list-controls';
import { EmptyState } from '../ui/states';
import { LoadState, ProgramPreview, FileLink, stateLabel } from './common';
export function Calendar() {
  const list = useList('calendar', {
    from: tehranDate(),
    to: addDays(tehranDate(), 30),
    sort: 'oldest',
    kind: 'all',
  });
  const data = resource(panelApi.useCalendarQuery(list.params));
  const dates = Array.from(new Set(data.data?.items.map((i) => i.date))).sort();
  if (list.params.sort === 'newest') dates.reverse();
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">نمای جلسات</span>
          <h1>تقویم تمرین</h1>
          <p className="muted">
            جلسه‌هایی که در برنامه‌ساز تاریخ مشخص دارند، اینجا نمایش داده می‌شوند.
          </p>
        </div>
      </div>
      <ListControls
        calendar
        list={list}
        busy={data.loading}
        label="فیلتر جلسات"
        placeholder="نام برنامه یا جلسه…"
        filters={[
          {
            name: 'kind',
            label: 'نوع جلسه',
            options: { all: 'همه جلسات', training: 'تمرین', rest: 'استراحت' },
          },
        ]}
      />
      {!data.data ? (
        <LoadState error={data.error} reload={data.reload} />
      ) : (
        <>
          {data.data.truncated && (
            <p className="form-error">نتایج زیاد است؛ بازه کوتاه‌تری انتخاب کنید.</p>
          )}
          {dates.length ? (
            <div className="calendar-agenda">
              {dates.map((date) => (
                <section className="card" key={date}>
                  <h2>{formatPersianDate(date)}</h2>
                  {data
                    .data!.items.filter((i) => i.date === date)
                    .map((i, n) => (
                      <Link
                        className="calendar-event"
                        key={`${i.programId}-${n}`}
                        href={`/coach/programs/${i.programId}`}
                      >
                        <b>{i.dayTitle}</b>
                        <span>{i.title}</span>
                        <small>{i.isRest ? 'استراحت' : stateLabel(i.state)}</small>
                      </Link>
                    ))}
                </section>
              ))}
            </div>
          ) : (
            <EmptyState title="جلسه‌ای در این بازه ثبت نشده">
              برای هر روز تمرین، تاریخ جلسه را در برنامه‌ساز وارد کنید.
            </EmptyState>
          )}
        </>
      )}
    </>
  );
}
export function StudentPrograms() {
  const list = useList('myPrograms');
  const r = resource(panelApi.useMyProgramsQuery(list.params, { refetchOnMountOrArgChange: true }));
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">مسیر قوی‌تر شدن</span>
          <h1>برنامه‌های من</h1>
          <p className="muted">نسخه‌هایی که دسترسی آن‌ها برای شما ثبت شده است.</p>
        </div>
      </div>
      <ListControls
        list={list}
        busy={r.loading}
        label="فیلتر برنامه‌های من"
        placeholder="عنوان برنامه یا هدف…"
        alphabetical
        filters={[statusFilter, pdfFilter]}
      />
      {!r.data ? (
        <LoadState error={r.error} reload={r.reload} />
      ) : r.data.items.length ? (
        <div className="program-grid">
          {r.data.items.map((v) => (
            <Link className="card program-card" href={`/student/programs/${v.id}`} key={v.id}>
              <span className="badge blue">
                نسخه {v.number} · {stateLabel(v.status)}
              </span>
              <h2>{v.snapshot.title}</h2>
              <p>{v.snapshot.goal}</p>
              <small>
                {formatPersianDate(v.snapshot.startDate)} تا {formatPersianDate(v.snapshot.endDate)}
              </small>
            </Link>
          ))}
        </div>
      ) : (
        <EmptyState title={list.filtered ? 'برنامه‌ای پیدا نشد' : 'هنوز برنامه‌ای در دسترس نیست'}>
          پس از انتشار برنامه و ثبت دسترسی دوره توسط مربی، برنامه اینجا نمایش داده می‌شود.
        </EmptyState>
      )}
      <Pagination list={list} data={r.data} busy={r.loading} />
    </>
  );
}
export function StudentVersion({ id }: { id: string }) {
  const r = resource(panelApi.useMyVersionQuery(id));
  if (!r.data) return <LoadState error={r.error} reload={r.reload} />;
  return (
    <section className="card">
      <div className="section-heading">
        <span className="badge blue">
          نسخه {r.data.number} · {r.data.coachName}
        </span>
        {r.data.pdfFileId ? (
          <FileLink id={r.data.pdfFileId} label="دریافت PDF" />
        ) : (
          <Button variant="ghost" loading={r.loading} onClick={r.reload}>
            {r.data.pdfStatus === 'failed' ? 'PDF فعلاً در دسترس نیست' : 'PDF در حال آماده‌سازی'} ·
            تازه‌سازی
          </Button>
        )}
      </div>
      <ProgramPreview program={r.data.snapshot} />
      <Link href="/student/programs" className="text-link">
        همه برنامه‌ها
      </Link>
    </section>
  );
}
export function Notifications() {
  const list = useList('notifications');
  const r = resource(panelApi.useNotificationsQuery(list.params));
  return (
    <>
      <div className="page-heading">
        <h1>اعلان‌ها</h1>
        <Button variant="secondary" loading={r.loading} onClick={r.reload}>
          تازه‌سازی
        </Button>
      </div>
      <ListControls
        list={list}
        busy={r.loading}
        label="فیلتر اعلان‌ها"
        placeholder="متن اعلان…"
        filters={[
          {
            name: 'kind',
            label: 'نوع اعلان',
            options: {
              all: 'همه اعلان‌ها',
              program: 'برنامه تازه',
              billing: 'پرداخت و عضویت',
              failed: 'نیاز به بررسی',
            },
          },
        ]}
      />
      {!r.data ? (
        <LoadState error={r.error} reload={r.reload} />
      ) : r.data.items.length ? (
        r.data.items.map((n) => (
          <article className="card notification-card" key={n.id}>
            <span className="badge blue">
              {n.type.endsWith('.failed')
                ? 'نیاز به بررسی'
                : n.type === 'program.published'
                  ? 'برنامه تازه'
                  : 'پرداخت و عضویت'}
            </span>
            <p>{n.message}</p>
            <small>
              {new Date(n.createdAt).toLocaleString('fa-IR', { timeZone: 'Asia/Tehran' })}
            </small>
          </article>
        ))
      ) : (
        <EmptyState title={list.filtered ? 'اعلانی پیدا نشد' : 'اعلان تازه‌ای ندارید'}>
          خبرهای برنامه، عضویت و پرداخت اینجا نمایش داده می‌شوند.
        </EmptyState>
      )}
      <Pagination list={list} data={r.data} busy={r.loading} />
    </>
  );
}
