'use client';
import Link from 'next/link';
import {
  ArrowUpLeft,
  Snowflake,
  CalendarCheck2,
  Users,
  UserRoundCheck,
  CalendarClock,
  Clock3,
  ReceiptText,
  FileWarning,
  Send,
  ClipboardList,
  Globe2,
  MapPin,
} from 'lucide-react';
import { formatToman, toJalaliInput } from '@zfr/shared';
import { panelApi, resource } from '@/store/data';
import { LoadState } from '../training/common';
const n = (value: number) => value.toLocaleString('fa-IR');
const people = '/coach/reports?kind=students';
const metrics = [
  ['total', 'کل شاگردان', Users],
  ['active', 'عضویت فعال', UserRoundCheck],
  ['online', 'آنلاین', Globe2],
  ['in_person', 'حضوری', MapPin],
] as const;
const alerts = [
  ['pending', 'رسید در انتظار بررسی', ReceiptText, '/coach/payments'],
  ['expiring', 'پایان عضویت تا ۳ روز دیگر', CalendarClock, people + '&filter=expiring'],
  ['ready', 'برنامه آماده انتشار', Send, '/coach/reports?kind=programs&filter=ready'],
  ['freezeRequested', 'درخواست فریز', CalendarCheck2, people + '&filter=freezeRequested'],
  ['frozen', 'عضویت فریز شده', Snowflake, people + '&filter=frozen'],
  ['expired', 'عضویت منقضی', Clock3, people + '&filter=expired'],
  ['missing', 'بدون برنامه جاری', ClipboardList, people + '&filter=missing'],
  ['failed', 'خطای ساخت PDF', FileWarning, '/coach/reports?kind=programs&filter=failed'],
] as const;
export function CoachDashboard() {
  const result = resource(
    panelApi.useCoachDashboardQuery(undefined, {
      pollingInterval: 60000,
      skipPollingIfUnfocused: true,
    }),
  );
  const data = result.data;
  if (!data) return <LoadState shape="dashboard" reload={result.reload} error={result.error} />;
  const peak = Math.max(1, ...data.trend.map((d) => d.amount));
  return (
    <div className="management">
      <div className="metrics">
        {metrics.map(([key, title, Icon]) => (
          <Link
            className="card metric"
            key={key}
            href={people + (key === 'total' ? '' : '&filter=' + key)}
          >
            <span>
              <Icon size={19} />
              {title}
            </span>
            <strong>{n(data.counts[key])}</strong>
            <ArrowUpLeft size={18} />
          </Link>
        ))}
      </div>
      <div className="desk-grid">
        <section className="revenue-panel">
          <div className="desk-heading">
            <h2>درآمد این ماه</h2>
            <Link href="/coach/reports">
              انتخاب بازه <ArrowUpLeft size={16} />
            </Link>
          </div>
          <strong>{formatToman(data.monthly)}</strong>
          <p>{n(data.receipts)} پرداخت در ماه جاری</p>
          <Link className="income-today" href="/coach/reports?period=today">
            امروز <b>{formatToman(data.daily)}</b>
            <ArrowUpLeft size={16} />
          </Link>
          <figure>
            <figcaption>درآمد هفت روز اخیر</figcaption>
            <div className="trend">
              {data.trend.map((d) => (
                <div key={d.date} title={formatToman(d.amount)}>
                  <div className="bar-well">
                    <i style={{ height: (100 * d.amount) / peak + '%' }} />
                  </div>
                  <span>
                    {toJalaliInput(d.date)
                      .slice(-5)
                      .replace(/\d/g, (c) => n(+c))}
                  </span>
                  <span className="sr-only">{formatToman(d.amount)}</span>
                </div>
              ))}
            </div>
          </figure>
        </section>
        <section className="card desk-alerts">
          <div className="desk-heading">
            <h2>مرکز هشدار</h2>
            <Link href="/coach/students">
              مشاهده شاگردان <ArrowUpLeft size={15} />
            </Link>
          </div>
          {alerts.map(([key, title, Icon, href]) => (
            <Link className="desk-alert" href={href} key={key}>
              <Icon size={18} />
              {title}
              <b data-active={!!data.counts[key]}>{n(data.counts[key])}</b>
              <ArrowUpLeft size={15} />
            </Link>
          ))}
        </section>
      </div>
      <section className="card desk-activity">
        <div className="desk-heading">
          <h2>فعالیت‌های اخیر</h2>
          <Link href="/coach/notifications">
            همه اعلان‌ها <ArrowUpLeft size={15} />
          </Link>
        </div>
        {data.activity.length ? (
          data.activity.map((item) => (
            <div className="recent-item" key={item.id}>
              <span>{item.message}</span>
              <time dateTime={item.createdAt}>
                {new Date(item.createdAt).toLocaleString('fa-IR', {
                  timeZone: 'Asia/Tehran',
                  dateStyle: 'short',
                  timeStyle: 'short',
                })}
              </time>
            </div>
          ))
        ) : (
          <p className="muted">هنوز رویدادی ثبت نشده است.</p>
        )}
      </section>
    </div>
  );
}
