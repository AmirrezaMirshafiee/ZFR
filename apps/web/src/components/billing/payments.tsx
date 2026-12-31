'use client';
import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Clipboard,
  Clock3,
  CreditCard,
  Landmark,
  Plus,
  ReceiptText,
  Settings2,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  formatPersianDate,
  formatToman,
  methodLabels,
  paymentLabels,
  type Membership,
  type Payment,
} from '@zfr/shared';
import { panelApi, resource } from '@/store/data';
import { api } from '@/lib/api';
import { Button } from '../ui/button';
import { Dialog } from '../ui/dialog';
import { Pagination, useList, ListControls } from '../ui/list-controls';
import { EmptyState } from '../ui/states';
import { Skeleton } from '../ui/states';
import { FileLink, LoadState } from '../training/common';
import { MembershipStatus } from './membership';
import { ManualForm, SettingsForm, ReceiptForm, ReviewForm } from './forms';

function CardDetails({ card }: { card: NonNullable<Membership['card']> }) {
  const [copied, setCopied] = useState(false);
  const number = card.number.match(/.{4}/g)?.join(' ');
  return (
    <div className="transfer-card">
      <div>
        <Landmark size={21} />
        {card.bank}
        <CreditCard className="card-chip" size={26} />
      </div>
      <b dir="ltr">{number}</b>
      <div>
        {card.holder}
        <button
          type="button"
          className="copy-card"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(card.number);
              setCopied(true);
              toast.success('شماره کارت کپی شد.');
            } catch {
              toast.error('شماره کارت را انتخاب و کپی کنید.');
            }
          }}
        >
          {copied ? <Check size={16} /> : <Clipboard size={16} />}
          {copied ? 'کپی شد' : 'کپی شماره کارت'}
        </button>
      </div>
    </div>
  );
}
function Renewal({ info, onReceipt }: { info: Membership; onReceipt: () => void }) {
  return (
    <section className="card renewal">
      <div className="renewal-info">
        <MembershipStatus info={info} />
        {info.pending ? (
          <div className="bill-hint">
            <Clock3 size={20} />
            رسید شما در صف بررسی مربی است. تا اعلام نتیجه نیازی به ارسال دوباره نیست.
          </div>
        ) : (
          <>
            <div className="renewal-price">
              <span className="muted">شهریهٔ دوره {info.months.toLocaleString('fa-IR')} ماهه</span>
              <strong>
                {info.fee === null
                  ? 'تعیین نشده'
                  : info.fee
                    ? formatToman(info.fee)
                    : 'معاف از شهریه'}
              </strong>
            </div>
            <p className="muted">{info.fee === 0 ? 'بازهٔ دورهٔ بعد' : 'بازه در صورت تأیید امروز'}</p>
            <b className="period-range">
              {formatPersianDate(info.next.startDate)} <ArrowLeft size={16} />{' '}
              {formatPersianDate(info.next.endDate)}
            </b>
          </>
        )}
      </div>
      {!info.pending && (
        <div className="renewal-pay">
          {info.card && !!info.fee ? (
            <>
              <CardDetails card={info.card} />
              {info.card.note && <p className="muted">{info.card.note}</p>}
              <Button variant="accent" onClick={onReceipt}>
                <Upload size={19} />
                واریز کردم، ارسال رسید
              </Button>
            </>
          ) : (
            <div className="bill-hint">
              <CreditCard size={22} />
              {info.fee === 0
                ? info.status === 'active' || info.status === 'expiring'
                  ? 'دورهٔ شما فعال است. برای تمدید دورهٔ رایگان نیازی به واریز نیست.'
                  : 'برای فعال‌سازی دورهٔ رایگان با مربی هماهنگ کنید.'
                : 'اطلاعات واریز هنوز تکمیل نشده است. پیش از پرداخت با مربی هماهنگ کنید.'}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
function ReceiptImage({ id }: { id: string }) {
  const [loaded, setLoaded] = useState(false);
  const [url, setUrl] = useState(''),
    [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void api<{ url: string }>('/files/' + id + '/url', { signal: controller.signal })
      .then((v) => {
        if (!controller.signal.aborted) setUrl(v.url);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [id]);
  if (failed) return <p className="muted">پیش‌نمایش در دسترس نیست. فایل رسید را دریافت کنید.</p>;
  if (!url) return <Skeleton shape="image" />;
  // Private URLs must stay out of Next's shared image optimizer.
  return (
    <a className="bill-image" href={url} target="_blank" rel="noopener noreferrer">
      {!loaded && <Skeleton shape="image" />}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        hidden={!loaded}
        onLoad={() => setLoaded(true)}
        src={url}
        alt="تصویر رسید واریز"
        onError={() => setFailed(true)}
      />
    </a>
  );
}
function Status({ p }: { p: Payment }) {
  return (
    <span className={'bill-status ' + p.status}>
      {p.method === 'free'
        ? 'رایگان'
        : p.period?.kind === 'exception'
          ? 'تمدید استثنایی'
          : paymentLabels[p.status]}
    </span>
  );
}
function Details({ p }: { p: Payment }) {
  return (
    <div className="bill-details">
      <div className="bill-line">
        <strong>{p.studentName}</strong>
        <Status p={p} />
      </div>
      {p.duplicateTracking && (
        <p role="alert" className="form-error">
          این کد پیگیری روی رسید دیگری هم ثبت شده است. پیش از تأیید، واریز را دوباره بررسی کنید.
        </p>
      )}
      <dl>
        {[
          ['مبلغ واریزی', formatToman(p.amount)],
          ['شهریه ثبت‌شده', formatToman(p.amountDueSnapshot)],
          ['مدت دوره', p.months.toLocaleString('fa-IR') + ' ماه شمسی'],
          ['تاریخ واریز', formatPersianDate(p.paidAt)],
          ['روش ثبت', methodLabels[p.method]],
          ['کد پیگیری', p.trackingNo || 'ثبت نشده'],
          ['پایان شماره کارت مبدأ', p.cardLast4],
          ['تخفیف', p.discount ? formatToman(p.discount) : ''],
          ['شروع دوره', p.period && formatPersianDate(p.period.startDate)],
          ['پایان دوره', p.period && formatPersianDate(p.period.endDate)],
        ].map(([label, value]) =>
          value ? (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ) : null,
        )}
      </dl>
      {p.reason && <p className="bill-hint">{p.reason}</p>}
      {p.receiptFileId && (
        <div className="bill-attachment">
          {p.receiptMime?.startsWith('image/') && (
            <ReceiptImage key={p.receiptFileId} id={p.receiptFileId} />
          )}
          <FileLink id={p.receiptFileId} label="دریافت فایل رسید" />
        </div>
      )}
    </div>
  );
}
type Modal =
  | { kind: 'settings' | 'manual' }
  | { kind: 'submit'; info: Membership }
  | { kind: 'review'; payment: Payment };
const canReview = (p: Payment) => p.status === 'pending' || (p.status === 'partial' && !p.period);
export function Payments({ self, csrfToken }: { self: boolean; csrfToken: string }) {
  const [modal, open] = useState<Modal | null>(null),
    [busy, setBusy] = useState(false);
  const [queue, setQueue] = useState(!self);
  const list = useList(self ? 'my-payments' : queue ? 'payment-queue' : 'payment-history');
  const result = resource(
    panelApi.usePaymentsQuery(
      { self, params: queue ? { ...list.params, status: 'pending' } : list.params },
      { pollingInterval: 60000, skipPollingIfUnfocused: true },
    ),
  );
  const membership = resource(
    panelApi.useMembershipQuery('me', {
      skip: !self,
      pollingInterval: 60000,
      skipPollingIfUnfocused: true,
    }),
  );
  const settings = resource(panelApi.useBillingSettingsQuery(undefined, { skip: self }));
  const data = result.data;
  const done = () => {
    open(null);
    list.reset();
  };
  const props = { csrfToken, busy, setBusy, done };
  const review = modal?.kind === 'review' ? modal.payment : null;
  // Keep the current receipt decision independent of the sort and page of the history.
  // The default history view uses the same RTK cache entry and makes only one request.
  const recent = panelApi.usePaymentsQuery(
    { self: true, params: { page: 1, q: '', sort: 'newest' } },
    { skip: !self, pollingInterval: 60000, skipPollingIfUnfocused: true },
  );
  const last = recent.currentData?.items[0];
  return (
    <div className="billing-page">
      <div className="page-heading">
        <div>
          <span className="eyebrow">{self ? 'دوره تمرینی من' : 'مدیریت شهریه'}</span>
          <h1>
            {self ? 'تمدید عضویت' : 'پرداخت‌ها'}
            <span className="orange">.</span>
          </h1>
          <p className="muted">
            {self
              ? 'وضعیت دوره، ارسال رسید و سوابق واریز'
              : 'رسیدها را با گردش حساب تطبیق دهید و نتیجه را ثبت کنید.'}
          </p>
        </div>
        {!self && (
          <div className="billing-tools">
            <Button variant="secondary" onClick={() => open({ kind: 'settings' })}>
              <Settings2 size={18} />
              کارت و شهریه
            </Button>
            <Button variant="accent" onClick={() => open({ kind: 'manual' })}>
              <Plus size={19} />
              ثبت دستی
            </Button>
          </div>
        )}
      </div>
      {self &&
        !membership.data?.pending &&
        last &&
        (last.status === 'rejected' || (last.status === 'partial' && !last.period)) && (
          <div className="form-error receipt-decision" role="status">
            <b>{last.status === 'rejected' ? 'رسید اخیر رد شد' : 'پرداخت اخیر ناقص است'}</b>
            <p>{last.reason}</p>
            <p>
              {last.status === 'rejected'
                ? 'پیش از واریز مجدد، دلیل رد را بررسی کنید. می‌توانید تصویر اصلاح‌شدهٔ همان رسید را بفرستید.'
                : 'پیش از واریز دوباره، مبلغ باقی‌مانده را با مربی بررسی کنید.'}
            </p>
          </div>
        )}
      {self ? (
        membership.data ? (
          <Renewal
            info={membership.data}
            onReceipt={() => open({ kind: 'submit', info: membership.data! })}
          />
        ) : (
          <LoadState shape="form" error={membership.error} reload={membership.reload} />
        )
      ) : settings.data ? (
        (!settings.data.card || settings.data.defaultFee === null) && (
          <div className="bill-setup">
            <span className="icon-tile">
              <CreditCard />
            </span>
            <div>
              <h2>تنظیم واریز کارت‌به‌کارت</h2>
              <p>برای دریافت رسید، کارت مقصد و شهریهٔ دوره را مشخص کنید.</p>
            </div>
            <Button size="small" variant="secondary" onClick={() => open({ kind: 'settings' })}>
              تکمیل تنظیمات <ArrowLeft size={16} />
            </Button>
          </div>
        )
      ) : (
        <LoadState shape="form" error={settings.error} reload={settings.reload} />
      )}
      <div className="billing-section">
        {self ? (
          <h2>سوابق پرداخت</h2>
        ) : (
          <div className="bill-tabs">
            <button type="button" aria-pressed={queue} onClick={() => setQueue(true)}>
              صف بررسی {data && <span>{data.pending.toLocaleString('fa-IR')}</span>}
            </button>
            <button type="button" aria-pressed={!queue} onClick={() => setQueue(false)}>
              تاریخچه پرداخت
            </button>
          </div>
        )}
        <Button
          size="small"
          variant="ghost"
          loading={result.loading || membership.loading}
          onClick={() => {
            result.reload();
            if (self) {
              membership.reload();
              if (list.filtered || list.params.page !== 1 || list.params.sort !== 'newest')
                recent.refetch();
            }
          }}
        >
          تازه‌سازی
        </Button>
      </div>
      <ListControls
        key={list.key}
        list={list}
        label="فیلتر پرداخت‌ها"
        busy={result.loading}
        placeholder={self ? 'کد پیگیری یا توضیح…' : 'نام شاگرد یا کد پیگیری…'}
        filters={
          queue
            ? []
            : [
                {
                  name: 'status',
                  label: 'وضعیت پرداخت',
                  options: { all: 'همه وضعیت‌ها', ...paymentLabels },
                },
                {
                  name: 'method',
                  label: 'روش پرداخت',
                  options: { all: 'همه روش‌ها', ...methodLabels },
                },
              ]
        }
      />
      {!data ? (
        <LoadState error={result.error} reload={result.reload} />
      ) : data.items.length ? (
        <section className="card payment-list" aria-label="فهرست پرداخت‌ها">
          {data.items.map((p) => (
            <article key={p.id} className="payment-row">
              <div className="payment-name">
                <span className="icon-tile">
                  <ReceiptText size={22} />
                </span>
                <div>
                  <h3>{self ? formatToman(p.amount) : p.studentName}</h3>
                  <span className="muted">{formatPersianDate(p.paidAt)}</span>
                </div>
              </div>
              <div className="payment-amount">
                {!self && <b>{formatToman(p.amount)}</b>}
                <span className="muted">{methodLabels[p.method]}</span>
              </div>
              <Status p={p} />
              <Button
                size="small"
                variant={queue ? 'primary' : 'secondary'}
                onClick={() => open({ kind: 'review', payment: p })}
              >
                {queue ? 'بررسی رسید' : 'جزئیات'}
                <ArrowLeft size={16} />
              </Button>
            </article>
          ))}
        </section>
      ) : (
        <EmptyState
          title={
            list.filtered
              ? 'پرداختی پیدا نشد'
              : queue
                ? 'رسیدی در صف نیست'
                : 'هنوز پرداختی ثبت نشده است'
          }
        >
          {list.filtered
            ? 'فیلترها را تغییر دهید.'
            : queue
              ? 'رسیدهای جدید شاگردان اینجا نمایش داده می‌شوند.'
              : 'پس از ثبت، جزئیات و وضعیت هر پرداخت را اینجا می‌بینید.'}
        </EmptyState>
      )}
      <Pagination list={list} data={data} busy={result.loading} />
      <Dialog
        open={!!modal}
        onOpenChange={(v) => {
          if (!v && !busy) open(null);
        }}
        busy={busy}
        title={
          modal?.kind === 'settings'
            ? 'کارت و شهریه'
            : modal?.kind === 'manual'
              ? 'ثبت دستی پرداخت یا دوره'
              : modal?.kind === 'submit'
                ? 'ارسال رسید'
                : !self && review && canReview(review)
                  ? 'بررسی رسید'
                  : 'جزئیات پرداخت'
        }
        description={review ? 'اطلاعات ثبت‌شده در زمان واریز' : 'مبالغ را به تومان وارد کنید.'}
      >
        {modal?.kind === 'settings' && <SettingsForm {...props} />}
        {modal?.kind === 'manual' && <ManualForm {...props} />}
        {modal?.kind === 'submit' && <ReceiptForm {...props} info={modal.info} />}
        {review && (
          <>
            <Details p={review} />
            {!self && canReview(review) && <ReviewForm {...props} payment={review} />}
          </>
        )}
      </Dialog>
    </div>
  );
}
