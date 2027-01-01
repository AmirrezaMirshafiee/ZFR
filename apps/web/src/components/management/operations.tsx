'use client';
import { Activity, Monitor, RefreshCw } from 'lucide-react';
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
        <>
          {data.localOnly && (
            <div className="ops-preview">
              <Monitor size={19} aria-hidden="true" />
              <div>
                <strong>اجرای محلی</strong>
                <p>
                  اعلان‌های خودکار فقط در پنل ثبت می‌شوند. ارسال پیامک و پوش خودکار و پشتیبان‌گیری
                  شبانه متوقف‌اند.
                </p>
              </div>
            </div>
          )}
          <div className="ops-grid">
            <div>
              <small>پردازشگر</small>
              <b className={!data.workerActive ? 'error-text' : ''}>
                {data.workerActive ? 'فعال' : 'بدون پاسخ اخیر'}
              </b>
              <small>آخرین اجرا · {stamp(data.lastDispatch)}</small>
            </div>
            <div>
              <small>بازگشت خودکار از فریز</small>
              <b className={!data.freezeActive ? 'error-text' : ''}>
                {data.freezeActive ? 'فعال' : 'بدون پاسخ اخیر'}
              </b>
              <small>آخرین بررسی · {stamp(data.lastFreezeCheck)}</small>
            </div>
            <div>
              <small>صف پردازش</small>
              <b>{data.queued.toLocaleString('fa-IR')} کار در صف</b>
              {data.deferred > 0 && (
                <small>{data.deferred.toLocaleString('fa-IR')} کار خارج از اجرای محلی</small>
              )}
              <small>{data.failed.toLocaleString('fa-IR')} خطا در امروز</small>
            </div>
            <div>
              <small>پشتیبان‌گیری شبانه</small>
              <b>
                {data.localOnly
                  ? 'توقف در اجرای محلی'
                  : !data.backupEnabled
                    ? 'تنظیم نشده'
                    : data.lastBackup
                      ? 'آخرین نسخه'
                      : 'در انتظار اولین اجرا'}
              </b>
              <small>آخرین نسخه · {stamp(data.lastBackup)}</small>
            </div>
            <div>
              <small>پیامک امروز</small>
              <b>{data.smsAccepted.toLocaleString('fa-IR')} ارسال پذیرفته‌شده</b>
              <small>{data.smsFailed.toLocaleString('fa-IR')} ارسال ناموفق</small>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
