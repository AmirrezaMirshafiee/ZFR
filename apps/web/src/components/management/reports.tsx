'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useAppDispatch, removeList } from '@/store';
import { toast } from 'sonner';
import { ArrowUpLeft, FileSpreadsheet } from 'lucide-react';
import {
  formatToman,
  formatPersianDate,
  monthStart,
  reportLabels,
  reportFilters,
  reportKinds,
  type ReportKind,
} from '@zfr/shared';
import { panelApi, resource, url } from '@/store/data';
import { ListControls, Pagination, useList } from '../ui/list-controls';
import { Button } from '../ui/button';
import { EmptyState } from '../ui/states';
import { LoadState } from '../training/common';
const descriptions = {
  income: 'مبلغ دریافتیِ پرداخت‌های تأییدشده و پرداخت‌های ناقص با مجوز تمدید، بر اساس تاریخ پرداخت.',
  debtors:
    'ماندهٔ جاری هر پرداخت ناقص پس از کسر واریزهای تکمیلی تأییدشده. برای تسویه روی ردیف بزنید.',
  students: 'شاگردان بایگانی‌نشده با وضعیت عضویت و برنامه امروز. تاریخ هر ردیف، روز ثبت شاگرد است.',
  renewals: 'دوره‌های بعد از اولین عضویت هر شاگرد، بر اساس تاریخ شروع دوره.',
  programs: 'آخرین وضعیت هر برنامه، بر اساس تاریخ شروع تمرین.',
};
export function Reports({
  kind,
  filter,
  daily,
  today,
}: {
  kind: ReportKind;
  filter: string;
  daily: boolean;
  today: string;
}) {
  const [exporting, setExporting] = useState(false);
  const [range, setRange] = useState(
    kind !== 'programs' && kind !== 'students' && kind !== 'debtors',
  );
  const list = useList(
    'report-' + kind + '-' + filter + '-' + range + '-' + daily + '-' + today,
    { filter: 'all', ...(range ? { from: daily ? today : monthStart(today), to: today } : {}) },
    { filter },
  );
  // Opening a dashboard metric must not reuse a previous visit's search and totals.
  const dispatch = useAppDispatch();
  useEffect(
    () => () => {
      dispatch(removeList(list.key));
    },
    [dispatch, list.key],
  );
  const result = resource(panelApi.useReportQuery({ kind, params: list.params }));
  const data = result.data;
  async function download() {
    setExporting(true);
    try {
      const response = await fetch(
        '/api/v1' + url('/reports/export', { ...list.params, kind }).path,
        { cache: 'no-store', signal: AbortSignal.timeout(60000) },
      );
      if (!response.ok || !response.headers.get('content-type')?.includes('spreadsheetml'))
        throw new Error();
      const href = URL.createObjectURL(await response.blob());
      const a = document.createElement('a');
      a.href = href;
      a.download = 'zfr-' + kind + '.xlsx';
      a.click();
      toast.success('فایل اکسل آماده شد.');
      setTimeout(() => URL.revokeObjectURL(href), 30000);
    } catch {
      toast.error('دانلود اکسل انجام نشد. دوباره تلاش کنید.');
    } finally {
      setExporting(false);
    }
  }
  return (
    <div className="reports">
      <div className="page-heading">
        <div>
          <span className="eyebrow">تیم ظفر</span>
          <h1>
            گزارش‌ها<span className="orange">.</span>
          </h1>
        </div>
        <Button
          variant="accent"
          disabled={!data?.total || result.loading}
          loading={exporting}
          onClick={download}
        >
          <FileSpreadsheet size={18} />
          خروجی اکسل
        </Button>
      </div>
      <nav className="report-tabs" aria-label="انتخاب گزارش">
        {reportKinds.map((k) => (
          <Link
            key={k}
            href={'/coach/reports?kind=' + k}
            aria-current={k === kind ? 'page' : undefined}
          >
            {reportLabels[k]}
          </Link>
        ))}
      </nav>
      <div className="desk-heading">
        <p className="muted">{descriptions[kind]}</p>
        {(kind === 'programs' || kind === 'debtors') && (
          <Button size="small" variant="secondary" onClick={() => setRange(!range)}>
            {range ? 'همه تاریخ‌ها' : 'انتخاب بازه'}
          </Button>
        )}
      </div>
      <ListControls
        key={list.key}
        list={list}
        label="فیلتر گزارش"
        busy={result.loading || exporting}
        placeholder="نام شاگرد یا شرح…"
        alphabetical
        calendar={range}
        report
        filters={[
          { name: 'filter', label: 'وضعیت', options: { all: 'همه موارد', ...reportFilters[kind] } },
        ]}
      />
      {!data ? (
        <LoadState error={result.error} reload={result.reload} />
      ) : (
        <>
          <section className="card report-card">
            <div className="report-total">
              <h2>
                {reportLabels[kind]} <small>{data.total.toLocaleString('fa-IR')} مورد</small>
              </h2>
              {data.amount !== null && <strong>{formatToman(data.amount)}</strong>}
            </div>
            {data.items.length ? (
              data.items.map((item) => (
                <Link className="report-line" key={item.id} href={item.href}>
                  <div>
                    <b>{item.name}</b>
                    <small>{item.detail}</small>
                  </div>
                  <span>{formatPersianDate(item.date)}</span>
                  <span className="badge blue">{item.label}</span>
                  <b>{item.amount === null ? '' : formatToman(item.amount)}</b>
                  <ArrowUpLeft size={17} />
                </Link>
              ))
            ) : (
              <EmptyState title="موردی پیدا نشد">
                برای دیدن نتیجه، فیلترها یا بازه را تغییر دهید.
              </EmptyState>
            )}
          </section>
          <Pagination list={list} data={data} busy={result.loading} />
        </>
      )}
    </div>
  );
}
