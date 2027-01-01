'use client';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import { useCommand } from '@/store/commands';
import { Failures } from '../management/failures';

import { tehranDate, addDays, formatPersianDate } from '@zfr/shared';
import { Archive, ArrowLeft } from 'lucide-react';
import { LockedProgram } from '../student/home';
import { Button } from '../ui/button';
import { panelApi, resource } from '@/store/data';
import { ListControls, Pagination, useList, statusFilter, pdfFilter } from '../ui/list-controls';
import { EmptyState, Skeleton } from '../ui/states';
import { LoadState, stateLabel } from './common';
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
  const dashboard = panelApi.useDashboardQuery(undefined, { refetchOnMountOrArgChange: true });
  const r = resource(panelApi.useMyProgramsQuery(list.params, { refetchOnMountOrArgChange: true }));
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">آرشیو تمرین</span>
          <h1>برنامه‌های من</h1>
          <p className="muted">
            نسخه‌های قبلی و فایل‌های PDF حتی پس از پایان عضویت در دسترس می‌مانند.
          </p>
        </div>
      </div>
      {dashboard.isLoading && <Skeleton shape="detail" />}
      {dashboard.currentData?.membership.resumeDate ? (
        <Link href="/student/payments#membership-freeze" className="card freeze-banner">
          عضویت فریز است. بازگشت در {formatPersianDate(dashboard.currentData.membership.resumeDate)}{' '}
          · مدیریت فریز
        </Link>
      ) : (
        dashboard.currentData?.locked && <LockedProgram payment={dashboard.currentData.payment} />
      )}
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
        <div className="student-archive">
          {r.data.items.map((v, index, items) => {
            const month = (stamp: string) =>
              new Date(stamp).toLocaleDateString('fa-IR', {
                month: 'long',
                year: 'numeric',
                timeZone: 'Asia/Tehran',
              });
            const heading = month(v.publishedAt);
            return (
              <div key={v.id}>
                {list.params.sort !== 'name' &&
                  (!index || heading !== month(items[index - 1]!.publishedAt)) && (
                    <h2>
                      <Archive size={16} /> {heading}
                    </h2>
                  )}
                <Link className="card archive-entry" href={'/student/programs/' + v.id}>
                  <div>
                    <span className="badge blue">
                      نسخه {v.number.toLocaleString('fa-IR')} ·{' '}
                      {dashboard.currentData?.active?.id === v.id
                        ? 'برنامه فعال'
                        : stateLabel(v.status)}
                    </span>
                    <h3>{v.snapshot.title}</h3>
                    <small className="muted">
                      {formatPersianDate(v.snapshot.startDate)} تا{' '}
                      {formatPersianDate(v.snapshot.endDate)}
                    </small>
                    <p>
                      {v.pdfStatus === 'ready'
                        ? 'مشاهده و دریافت PDF'
                        : v.pdfStatus === 'queued'
                          ? 'در حال ساخت PDF'
                          : 'مشاهده برنامه'}
                    </p>
                  </div>
                  <ArrowLeft size={20} />
                </Link>
              </div>
            );
          })}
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
export function Notifications({
  csrfToken,
  coach = false,
}: {
  csrfToken: string;
  coach?: boolean;
}) {
  const api = useCommand();
  const unread = panelApi.useUnreadQuery();
  const [busy, setBusy] = useState('');
  async function mark(id: string) {
    setBusy(id);
    try {
      await api('/notifications/' + (id === 'all' ? 'read-all' : id + '/read'), {
        method: 'POST',
        csrfToken,
      });
      if (id === 'all') toast.success('همه اعلان‌ها خوانده شدند.');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'درخواست انجام نشد.');
    } finally {
      setBusy('');
    }
  }
  const list = useList('notifications');
  const r = resource(panelApi.useNotificationsQuery(list.params));
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>اعلان‌ها</h1>
          <p className="muted">
            {unread.isLoading ? (
              <span className="shimmer" style={{ width: 110, height: 14 }} />
            ) : unread.data ? (
              unread.data.count.toLocaleString('fa-IR') + ' پیام خوانده‌نشده'
            ) : (
              'شمارنده در دسترس نیست'
            )}
          </p>
        </div>
        <div className="manage-tools">
          <Button
            loading={busy === 'all'}
            disabled={!!busy || !unread.data?.count}
            onClick={() => mark('all')}
          >
            خواندن همه
          </Button>
          <Button variant="secondary" loading={r.loading} onClick={r.reload}>
            تازه‌سازی
          </Button>
        </div>
      </div>
      {coach && <Failures />}
      <ListControls
        list={list}
        busy={r.loading}
        label="فیلتر اعلان‌ها"
        placeholder="متن اعلان…"
        filters={[
          {
            name: 'read',
            label: 'وضعیت خواندن',
            options: { all: 'همه پیام‌ها', no: 'خوانده‌نشده', yes: 'خوانده‌شده' },
          },
          {
            name: 'kind',
            label: 'نوع اعلان',
            options: {
              all: 'همه اعلان‌ها',
              program: 'برنامه و تمرین',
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
          <article
            className={'card notification-card' + (!n.readAt ? ' is-unread' : '')}
            key={n.id}
          >
            <span className="badge blue">
              {n.type.endsWith('.failed')
                ? 'نیاز به بررسی'
                : n.type === 'workout.completed'
                  ? 'گزارش تمرین'
                  : n.type === 'program.published'
                    ? 'برنامه تازه'
                    : 'پرداخت و عضویت'}
            </span>
            <p>{n.message}</p>
            {n.type === 'membership.freeze' && n.studentId && (
              <Link
                className="text-link"
                href={'/coach/students/' + n.studentId + '#membership-freeze'}
              >
                بررسی فریز عضویت
              </Link>
            )}
            {n.type === 'workout.completed' && n.studentId && (
              <Link
                className="text-link"
                href={'/coach/students/' + n.studentId + '#workout-history'}
              >
                مشاهده گزارش تمرین
              </Link>
            )}
            {!n.readAt && (
              <Button
                size="small"
                variant="secondary"
                loading={busy === n.id}
                disabled={!!busy}
                onClick={() => mark(n.id)}
              >
                خواندم
              </Button>
            )}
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
