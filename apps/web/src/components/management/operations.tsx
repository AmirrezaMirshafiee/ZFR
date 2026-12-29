'use client';
import { Activity, RefreshCw } from 'lucide-react';
import { panelApi, resource } from '@/store/data';
import { LoadState } from '../training/common';
import { Button } from '../ui/button';

const stamp = (v: string | null) =>
  v
    ? new Date(v).toLocaleString('fa-IR', {
        timeZone: 'Asia/Tehran',
        dateStyle: 'short',
        timeStyle: 'short',
      })
    : 'ثبت نشده';
export function OperationsPanel() {
  const result = resource(
    panelApi.useOperationsQuery(undefined, {
      pollingInterval: 60000,
      skipPollingIfUnfocused: true,
    }),
  );
  const data = result.data;
  return (
    <section className="card operations">
      <div className="desk-heading">
        <h2>
          <Activity size={20} />
          وضعیت سرویس‌ها
        </h2>
        <Button variant="secondary" size="small" loading={result.loading} onClick={result.reload}>
          <RefreshCw size={15} />
          بررسی دوباره
        </Button>
      </div>
      {!data ? (
        <LoadState shape="form" error={result.error} reload={result.reload} />
      ) : (
        <div className="ops-grid">
          <div>
            <small>پردازشگر</small>
            <b className={!data.workerActive ? 'error-text' : ''}>
              {data.workerActive ? 'فعال' : 'بدون پاسخ اخیر'}
            </b>
            <small>آخرین اجرا · {stamp(data.lastDispatch)}</small>
          </div>
          <div>
            <small>صف پردازش</small>
            <b>{data.queued.toLocaleString('fa-IR')} کار در صف</b>
            <small>{data.failed.toLocaleString('fa-IR')} خطا در امروز</small>
          </div>
          <div>
            <small>پشتیبان‌گیری شبانه</small>
            <b>
              {!data.backupEnabled
                ? 'تنظیم نشده'
                : data.lastBackup
                  ? 'آخرین نسخه'
                  : 'در انتظار اولین اجرا'}
            </b>
            <small>{stamp(data.lastBackup)}</small>
          </div>
          <div>
            <small>پیامک امروز</small>
            <b>{data.smsAccepted.toLocaleString('fa-IR')} ارسال پذیرفته‌شده</b>
            <small>{data.smsFailed.toLocaleString('fa-IR')} ارسال ناموفق</small>
          </div>
        </div>
      )}
    </section>
  );
}
