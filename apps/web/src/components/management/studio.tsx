'use client';
import { OperationsPanel } from './operations';
import { useState } from 'react';
import Image from 'next/image';
import { toast } from 'sonner';
import { CreditCard, FileText, MessageSquare, CalendarDays, Radio } from 'lucide-react';
import { latinDigits, messageLabels, studioSchema, type StudioSettings } from '@zfr/shared';
import { useCommand } from '@/store/commands';
import { panelApi, resource } from '@/store/data';
import { Skeleton } from '../ui/states';
import { Button } from '../ui/button';
import { Field, SelectField, TextAreaField } from '../ui/field';
import { Dialog } from '../ui/dialog';
import { ValidatedForm } from '../ui/form';
import { SettingsForm } from '../billing/forms';
import { LoadState, messageOf } from '../training/common';

export function Studio({ csrfToken }: { csrfToken: string }) {
  const result = resource(panelApi.useStudioQuery());
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false);
  if (!result.data) return <LoadState shape="form" error={result.error} reload={result.reload} />;
  return (
    <div className="management">
      <div className="desk-grid">
        <section className="card studio-box">
          <h2>
            <CreditCard />
            پرداخت و شهریه
          </h2>
          <p className="muted">مبلغ پیش‌فرض، کارت مقصد و راهنمای واریز شاگردان را تنظیم کنید.</p>
          <Dialog
            open={open}
            onOpenChange={setOpen}
            busy={busy}
            title="تنظیمات پرداخت"
            description="شهریه اختصاصی شاگردان حفظ می‌شود."
            trigger={<Button variant="secondary">ویرایش اطلاعات پرداخت</Button>}
          >
            <SettingsForm
              csrfToken={csrfToken}
              busy={busy}
              setBusy={setBusy}
              done={() => setOpen(false)}
            />
          </Dialog>
        </section>
        <Limo />
      </div>
      <OperationsPanel />
      <StudioForm initial={result.data} csrfToken={csrfToken} />
    </div>
  );
}
function Limo() {
  const result = panelApi.useSmsInfoQuery(undefined, {
    refetchOnFocus: false,
    refetchOnReconnect: false,
    refetchOnMountOrArgChange: 60,
  });
  const info = result.data;
  const sender = info?.sender;
  const { data: ops } = panelApi.useOperationsQuery();
  const prices = info?.rates.map((rate) => rate.rial) ?? [];
  const accepted = ops?.smsAccepted ?? 0;
  return (
    <section className="card studio-box">
      <h2>
        <Radio />
        لیمو اس‌ام‌اس
      </h2>
      <p className="muted">وضعیت اتصال و اعتبار حساب بدون ارسال پیامک بررسی می‌شود.</p>
      <Button variant="secondary" loading={result.isFetching} onClick={() => result.refetch()}>
        استعلام وضعیت لیمو
      </Button>
      {result.isFetching ? (
        <Skeleton shape="form" />
      ) : result.isError ? (
        <p role="alert" className="form-error">
          استعلام ممکن نشد. اتصال و تنظیمات سرویس را بررسی کنید.
        </p>
      ) : (
        info && (
          <div role="status">
            {info.connected ? (
              <>
                <p>اتصال برقرار است · {info.credit?.toLocaleString('fa-IR')} ریال اعتبار</p>
                <p>ورود و بازیابی رمز به لیمو متصل است.</p>
                <p>ظرفیت تقریبی {info.smsCount?.toLocaleString('fa-IR')} پیامک</p>
                {!!prices.length && accepted > 0 && (
                  <p>
                    برآورد امروز برای پیام‌های تک‌بخشی از{' '}
                    {(Math.min(...prices) * accepted).toLocaleString('fa-IR')} تا{' '}
                    {(Math.max(...prices) * accepted).toLocaleString('fa-IR')} ریال است. هزینه قطعی
                    را در صورت‌حساب لیمو ببینید.
                  </p>
                )}
                {!!info.rates.length && (
                  <details className="rate-list">
                    <summary>تعرفه اپراتورها</summary>
                    {info.rates.map((rate) => (
                      <div key={rate.operator} className="recent-item">
                        <b dir="ltr">{rate.operator}</b>
                        <span>{rate.rial.toLocaleString('fa-IR')} ریال</span>
                      </div>
                    ))}
                  </details>
                )}
                <p>
                  {info.patternCount?.toLocaleString('fa-IR')} الگو در پنل ·{' '}
                  {sender ? 'خط ارسال تنظیم شده' : 'خط ارسال تنظیم نشده'}
                </p>
                {sender && !info.patternCount && (
                  <p className="muted">
                    خط ثبت شده است. وضعیت تحویل را در «اعلان‌ها» و بخش «ارسال‌های ناموفق» بررسی
                    کنید.
                  </p>
                )}
                {info.configured.length > 0 && (
                  <p>الگوهای تنظیم‌شده برای {info.configured.join('، ')}</p>
                )}
                {!sender && (!info.patternCount || info.configured.length < 5) && (
                  <p className="muted">
                    برای ارسال پیامکِ اعلان‌های بدون الگو، شمارهٔ فرستنده را در «خط پیامکی لیمو» ثبت
                    کنید.
                  </p>
                )}
              </>
            ) : (
              <p>اتصال لیمو روی این محیط تنظیم نشده است.</p>
            )}
          </div>
        )
      )}
    </section>
  );
}
function StudioForm({ initial, csrfToken }: { initial: StudioSettings; csrfToken: string }) {
  const api = useCommand();
  const [values, setValues] = useState(initial);
  const [logo, setLogo] = useState(initial.logo);
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function upload(file: File) {
    if (busy || reading) return;
    setReading(true);
    setError('');
    try {
      if (
        !['image/jpeg', 'image/webp', 'image/png'].includes(file.type) ||
        !file.size ||
        file.size > 130 * 1024
      )
        throw new Error('تصویر PNG، JPEG یا WebP تا ۱۳۰ کیلوبایت انتخاب کنید.');
      const source = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('خواندن تصویر ناموفق بود.'));
        reader.readAsDataURL(file);
      });
      setLogo(source);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setReading(false);
    }
  }
  return (
    <ValidatedForm
      className="management"
      onSubmit={async (e) => {
        if (reading || busy) return;
        const form = new FormData(e.currentTarget);
        const parsed = studioSchema.safeParse({
          revision: values.revision,
          smsSender: form.get('smsSender') ?? '',
          defaultDuration: Number(latinDigits(String(form.get('defaultDuration')))),
          pdfTheme: form.get('pdfTheme'),
          pdfFooter: form.get('pdfFooter'),
          logo,
          reminderDays: form.getAll('reminderDays').map(Number),
          messages: Object.fromEntries(
            Object.keys(messageLabels).map((key, i) => [key, form.get('text' + i)]),
          ),
        });
        if (!parsed.success) {
          setError('مقدارهای فرم و متن پیام‌ها را بررسی کنید. استفاده از < و > در پیام مجاز نیست.');
          return;
        }
        setBusy(true);
        setError('');
        try {
          const saved = await api<StudioSettings>('/settings/studio', {
            method: 'PUT',
            body: parsed.data,
            csrfToken,
          });
          setValues(saved);
          setLogo(saved.logo);
          toast.success('تنظیمات تیم ذخیره شد.');
        } catch (e) {
          setError(messageOf(e));
        } finally {
          setBusy(false);
        }
      }}
    >
      <fieldset disabled={busy} className="desk-grid">
        <section className="card studio-box">
          <h2>
            <CalendarDays />
            دوره و یادآوری
          </h2>
          <Field
            label="مدت دوره پیش‌فرض (ماه)"
            required
            name="defaultDuration"
            inputMode="numeric"
            maxLength={2}
            defaultValue={values.defaultDuration}
            hint="برای شاگردان جدید، بین ۱ تا ۲۴ ماه"
          />
          <p>زمان یادآوری پایان عضویت</p>
          {([3, 1, 0] as const).map((days) => (
            <label className="day-check" key={days}>
              <input
                type="checkbox"
                name="reminderDays"
                value={days}
                defaultChecked={values.reminderDays.includes(days)}
              />
              {days === 0 ? 'روز پایان عضویت' : days.toLocaleString('fa-IR') + ' روز قبل'}
            </label>
          ))}
        </section>
        <section className="card studio-box">
          <h2>
            <FileText />
            ظاهر PDF برنامه
          </h2>
          <SelectField name="pdfTheme" label="قالب" defaultValue={values.pdfTheme}>
            <option value="classic">ظفر · نارنجی</option>
            <option value="mono">تک‌رنگ</option>
            <option value="ocean">سبز دریایی</option>
          </SelectField>
          <Field
            name="pdfFooter"
            label="متن پایین صفحه"
            maxLength={100}
            defaultValue={values.pdfFooter}
            placeholder="هر روز، یک قدم قوی‌تر"
          />
          <div className="manage-tools">
            <Image
              unoptimized
              width={70}
              height={48}
              className="studio-mark"
              src={logo || '/images/logo-black.png'}
              alt="پیش‌نمایش لوگو"
            />
            <label className="logo-upload button button-secondary button-small">
              {reading ? 'در حال خواندن تصویر…' : 'انتخاب لوگو'}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                disabled={reading}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (file) void upload(file);
                }}
              />
            </label>
            {logo && (
              <Button size="small" variant="ghost" disabled={reading} onClick={() => setLogo(null)}>
                لوگوی پیش‌فرض
              </Button>
            )}
          </div>
          <small className="muted">
            PNG، JPEG یا WebP تا ۱۳۰ کیلوبایت. تغییرات برای نسخه‌های بعدی است.
          </small>
        </section>
      </fieldset>
      <fieldset disabled={busy} className="card studio-box">
        <h2>
          <Radio />
          خط پیامکی لیمو
        </h2>
        <Field
          name="smsSender"
          label="شماره فرستنده لیمو"
          inputMode="numeric"
          dir="ltr"
          autoComplete="off"
          maxLength={20}
          defaultValue={values.smsSender ?? ''}
          hint="شمارهٔ خط فعال را از بخش ارسال پیامک لیمو وارد کنید. این کادر برای کلید دسترسی یا شمارهٔ شخصی نیست."
        />
        <p className="muted">
          با ذخیرهٔ تنظیمات تیم، این خط برای اعلان‌های بدون الگو استفاده می‌شود. اگر کادر خالی باشد،
          خط تنظیم‌شده روی سرور استفاده می‌شود. کد ورود به این خط نیاز ندارد.
        </p>
      </fieldset>
      <fieldset disabled={busy} className="card studio-box">
        <h2>
          <MessageSquare />
          متن اعلان‌های داخل پنل
        </h2>
        <p className="muted">
          برای حفظ متن پیش‌فرض، کادر را خالی بگذارید. از <code dir="ltr">{'{name}'}</code> برای نام
          شاگرد و <code dir="ltr">{'{message}'}</code> برای متن اصلی استفاده کنید. الگوهای پیامک در
          لیمو مدیریت می‌شوند.
        </p>
        <div className="form-grid">
          {Object.entries(messageLabels).map(([key, title], i) => (
            <TextAreaField
              key={key}
              label={title}
              name={'text' + i}
              rows={4}
              maxLength={200}
              placeholder="متن پیش‌فرض"
              defaultValue={values.messages[key as keyof typeof messageLabels] || ''}
            />
          ))}
        </div>
      </fieldset>
      {error && (
        <div className="form-error" role="alert">
          {error}
        </div>
      )}
      <div className="manage-tools">
        <Button type="submit" variant="accent" disabled={reading} loading={busy}>
          ذخیره تنظیمات تیم
        </Button>
      </div>
    </ValidatedForm>
  );
}
