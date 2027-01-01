'use client';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Upload, ShieldCheck } from 'lucide-react';
import { z } from 'zod';
import {
  billingSettingsSchema,
  manualSchema,
  periodSchema,
  approveSchema,
  partialSchema,
  rejectSchema,
  receiptSchema,
  settlementSchema,
  debtBalance,
  type Debt,
  parseToman,
  tehranDate,
  fromJalaliInput,
  formatToman,
  formatPersianDate,
  methodLabels,
  latinDigits,
  type Membership,
  type BillingSettings,
  type Payment,
} from '@zfr/shared';
import { panelApi, resource } from '@/store/data';
import { useCommand } from '@/store/commands';
import { ValidatedForm } from '../ui/form';
import { Field, SelectField, TextAreaField } from '../ui/field';
import { JalaliDateField } from '../ui/jalali-date-field';
import { Button } from '../ui/button';
import { StudentPicker, LoadState, messageOf } from '../training/common';
import { MembershipStatus } from './membership';

export type FormProps = {
  csrfToken: string;
  busy: boolean;
  setBusy: (value: boolean) => void;
  done: () => void;
};
const str = (data: FormData, key: string) => String(data.get(key) ?? '').trim();
const amount = (data: FormData, key = 'amount') => parseToman(str(data, key) || '0');
function quote(info: Membership) {
  return { expectedFee: info.fee, settingsRevision: info.settingsRevision, months: info.months };
}
function RecordForm({
  busy,
  setBusy,
  done,
  label,
  success,
  submit,
  children,
  disabled = false,
}: FormProps & {
  label: string;
  success: string;
  submit: (data: FormData) => Promise<unknown>;
  children: ReactNode;
  disabled?: boolean;
}) {
  const [error, setError] = useState('');
  return (
    <ValidatedForm
      method="post"
      className="bill-form"
      onSubmit={async (e) => {
        const data = new FormData(e.currentTarget);
        setError('');
        setBusy(true);
        try {
          await submit(data);
          toast.success(success);
          done();
        } catch (e) {
          setError(
            e instanceof z.ZodError
              ? 'اطلاعات فرم را بررسی کنید. ' +
                  (e.issues.find((i) => /[آ-ی]/.test(i.message))?.message ?? '')
              : messageOf(e),
          );
        } finally {
          setBusy(false);
        }
      }}
    >
      <fieldset disabled={busy}>
        {children}
        {error && (
          <div role="alert" className="form-error">
            {error}
          </div>
        )}
        <div className="form-actions">
          <Button type="submit" variant="accent" disabled={disabled} loading={busy}>
            {busy ? 'در حال ثبت…' : label}
          </Button>
        </div>
      </fieldset>
    </ValidatedForm>
  );
}
function DepositFields({ fee, manual = false }: { fee: number; manual?: boolean }) {
  return (
    <div className="form-grid">
      <Field
        label="مبلغ واریزی (تومان)"
        name="amount"
        inputMode="numeric"
        dir="ltr"
        maxLength={14}
        required
        defaultValue={fee / 10}
      />
      <JalaliDateField
        label="تاریخ واریز"
        name="paidAt"
        required
        defaultValue={tehranDate()}
        maxDate={tehranDate()}
      />
      <Field
        label="کد پیگیری"
        name="trackingNo"
        maxLength={40}
        inputMode="numeric"
        dir="ltr"
        placeholder="اختیاری"
      />
      {!manual && (
        <Field
          label="چهار رقم آخر کارت مبدأ"
          name="cardLast4"
          inputMode="numeric"
          dir="ltr"
          maxLength={4}
          placeholder="اختیاری"
        />
      )}
      {manual && (
        <SelectField label="روش پرداخت" name="method" required>
          {(['cash', 'pos', 'transfer'] as const).map((key) => (
            <option key={key} value={key}>
              {methodLabels[key]}
            </option>
          ))}
        </SelectField>
      )}
    </div>
  );
}
export function SettingsForm(props: FormProps) {
  const result = resource(panelApi.useBillingSettingsQuery());
  if (!result.data) return <LoadState shape="form" error={result.error} reload={result.reload} />;
  return <SettingsEditor {...props} initial={result.data} />;
}
function SettingsEditor({ initial, ...props }: FormProps & { initial: BillingSettings }) {
  // Submit the revision the coach saw when opening the form, even after a focus refetch.
  const [settings] = useState(initial);
  const api = useCommand();
  return (
    <RecordForm
      {...props}
      label="ذخیره تنظیمات"
      success="تنظیمات پرداخت ذخیره شد."
      submit={async (d) => {
        const card = {
          number: str(d, 'cardNumber'),
          bank: str(d, 'bank'),
          holder: str(d, 'holder'),
          note: str(d, 'note'),
        };
        if (
          Object.values(card).some(Boolean) &&
          (!card.number || card.bank.length < 2 || card.holder.length < 2)
        )
          throw Error('شماره کارت، نام بانک و نام صاحب کارت را کامل کنید.');
        const body = billingSettingsSchema.parse({
          defaultFee: str(d, 'defaultFee') ? amount(d, 'defaultFee') : null,
          revision: settings.revision,
          card: card.number ? card : null,
        });
        return api('/settings', { method: 'PUT', body, csrfToken: props.csrfToken });
      }}
    >
      <Field
        name="defaultFee"
        label="شهریه پیش‌فرض دوره (تومان)"
        inputMode="numeric"
        dir="ltr"
        maxLength={14}
        defaultValue={settings.defaultFee ? settings.defaultFee / 10 : ''}
        hint="شهریه اختصاصی پروفایل شاگرد در اولویت است."
      />
      <div className="form-grid">
        <Field
          name="cardNumber"
          label="شماره کارت مقصد"
          className="span-2"
          dir="ltr"
          inputMode="numeric"
          maxLength={24}
          autoComplete="off"
          defaultValue={settings.card?.number}
        />
        <Field
          name="holder"
          label="نام صاحب کارت"
          minLength={2}
          maxLength={90}
          defaultValue={settings.card?.holder}
        />
        <Field
          name="bank"
          label="نام بانک"
          minLength={2}
          maxLength={60}
          defaultValue={settings.card?.bank}
        />
        <TextAreaField
          name="note"
          label="راهنمای واریز برای شاگرد"
          rows={2}
          maxLength={300}
          defaultValue={settings.card?.note}
        />
      </div>
      <p className="muted">برای غیرفعال‌کردن واریز، همهٔ فیلدهای کارت و راهنما را خالی بگذارید.</p>
    </RecordForm>
  );
}
export function ReceiptForm({
  info,
  debt,
  ...props
}: FormProps & { info: Membership; debt?: Debt }) {
  const api = useCommand();
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState('');
  const [uploaded, setUploaded] = useState('');
  return (
    <RecordForm
      {...props}
      label="ارسال برای مربی"
      disabled={!file || !!fileError}
      success="رسید برای بررسی ارسال شد."
      submit={async (d) => {
        if (!file) throw Error('فایل رسید را انتخاب کنید.');
        const values = receiptSchema.omit({ receiptFileId: true }).parse({
          ...quote(info),
          ...(debt ? { debtId: debt.id, months: debt.months, expectedFee: debt.balance } : {}),
          paidAt: fromJalaliInput(str(d, 'paidAt')),
          amount: amount(d),
          trackingNo: str(d, 'trackingNo'),
          cardLast4: str(d, 'cardLast4'),
        });
        if (debt && values.amount > debt.balance) throw Error('مبلغ از ماندهٔ بدهی بیشتر است.');
        let receiptFileId = uploaded;
        if (!receiptFileId) {
          const data = new FormData();
          data.append('kind', 'receipt');
          data.append('file', file);
          receiptFileId = (
            await api<{ id: string }>('/files', {
              method: 'POST',
              csrfToken: props.csrfToken,
              body: data,
            })
          ).id;
          setUploaded(receiptFileId);
        }
        return api('/me/payments', {
          method: 'POST',
          csrfToken: props.csrfToken,
          body: { ...values, receiptFileId },
        });
      }}
    >
      <label className="field receipt-upload">
        <span>
          <Upload size={19} /> فایل رسید واریز
        </span>
        <input
          type="file"
          className="sr-only"
          disabled={props.busy}
          aria-label="انتخاب فایل رسید"
          required
          accept="image/jpeg,image/png,image/webp,application/pdf"
          aria-invalid={!!fileError}
          onChange={(e) => {
            const f = e.currentTarget.files?.[0] ?? null;
            setFile(f);
            setUploaded('');
            setFileError(
              !f
                ? 'فایل را انتخاب کنید.'
                : !['image/jpeg', 'image/webp', 'image/png', 'application/pdf'].includes(f.type) ||
                    !f.size ||
                    f.size > 5 * 1024 * 1024
                  ? 'فایل معتبر تا سقف ۵ مگابایت انتخاب کنید.'
                  : '',
            );
          }}
        />
        <span className="receipt-filename">
          <b>{file ? 'تغییر فایل' : 'انتخاب فایل'}</b>
          <bdi>{file?.name ?? 'هنوز فایلی انتخاب نشده است'}</bdi>
        </span>
        {fileError ? (
          <span className="error-text" role="alert">
            {fileError}
          </span>
        ) : (
          <small className="muted">
            تصویر JPG، PNG، WebP یا PDF بدون رمز تا ۱۰ صفحه و ۵ مگابایت
          </small>
        )}
      </label>
      <DepositFields fee={debt?.balance ?? info.fee!} />
      <p className="bill-hint">
        <ShieldCheck size={18} />{' '}
        {debt
          ? 'پس از تأیید مربی از بدهی ' +
            formatPersianDate(debt.paidAt) +
            ' کسر می‌شود. ماندهٔ فعلی ' +
            formatToman(debt.balance)
          : 'پس از تأیید واریز توسط مربی، دورهٔ شما فعال می‌شود.'}
      </p>
    </RecordForm>
  );
}
function Reason({ label = 'دلیل' }: { label?: string }) {
  return (
    <TextAreaField name="reason" label={label} minLength={3} maxLength={500} required rows={2} />
  );
}
function Discount({ value = 0 }: { value?: number }) {
  return (
    <Field
      label="تخفیف (تومان)"
      name="discount"
      dir="ltr"
      inputMode="numeric"
      maxLength={14}
      defaultValue={value / 10}
      required
    />
  );
}
export function ManualForm(props: FormProps) {
  const [student, setStudent] = useState('');
  const [mode, setMode] = useState('paid');
  const [requestId] = useState(() => crypto.randomUUID());
  const api = useCommand();
  const r = resource(panelApi.useMembershipQuery(student, { skip: !student }));
  const info = r.data,
    free = mode === 'free';
  return (
    <RecordForm
      {...props}
      label={free ? 'ثبت دوره رایگان' : 'ثبت پرداخت و تمدید'}
      disabled={!info || info.pending || (!free && !info.fee)}
      success="دوره ثبت شد."
      submit={async (d) => {
        if (!info) throw Error('شاگرد را انتخاب کنید.');
        const reason = str(d, 'reason') || undefined;
        const body = free
          ? periodSchema.parse({
              kind: 'free',
              months: Number(latinDigits(str(d, 'defaultDuration'))),
              reason,
              requestId,
            })
          : manualSchema.parse({
              ...quote(info),
              requestId,
              studentId: student,
              amount: amount(d),
              paidAt: fromJalaliInput(str(d, 'paidAt')),
              method: str(d, 'method'),
              trackingNo: str(d, 'trackingNo'),
              discount: amount(d, 'discount'),
              reason,
              exception: mode === 'exception',
            });
        return api(free ? '/students/' + student + '/periods' : '/payments/manual', {
          method: 'POST',
          csrfToken: props.csrfToken,
          body,
        });
      }}
    >
      <StudentPicker value={student} onChange={setStudent} />
      <SelectField label="نوع ثبت" value={mode} onChange={(e) => setMode(e.target.value)}>
        <option value="paid">پرداخت کامل</option>
        <option value="discount">پرداخت با تخفیف</option>
        <option value="exception">پرداخت ناقص با تمدید استثنایی</option>
        <option value="free">دوره رایگان</option>
      </SelectField>
      {student && !info && <LoadState shape="form" error={r.error} reload={r.reload} />}
      {info && (
        <div key={student + mode} className="bill-fields">
          <MembershipStatus info={info} />
          {info.pending ? (
            <p role="alert" className="form-error">
              ابتدا رسید در انتظار بررسی را تعیین تکلیف کنید.
            </p>
          ) : free ? (
            <Field
              label="مدت دوره (ماه شمسی)"
              name="defaultDuration"
              inputMode="numeric"
              maxLength={2}
              required
              defaultValue={info.months}
            />
          ) : info.fee ? (
            <>
              <div className="bill-hint">
                شهریه دوره {info.months.toLocaleString('fa-IR')} ماهه · {formatToman(info.fee)} ·
                شروع از {formatPersianDate(info.next.startDate)}
              </div>
              <DepositFields fee={info.fee} manual />
              {mode === 'discount' && <Discount />}
            </>
          ) : (
            <p className="form-error">
              شهریه‌ای برای این شاگرد تعیین نشده است. دوره رایگان یا تنظیم شهریه را انتخاب کنید.
            </p>
          )}
          {mode !== 'paid' && <Reason />}
        </div>
      )}
    </RecordForm>
  );
}
export function ReviewForm({ payment: p, ...props }: FormProps & { payment: Payment }) {
  const api = useCommand();
  const missing = p.debtId ? 0 : debtBalance(p);
  const later = p.status === 'partial';
  const [mode, setMode] = useState(later ? 'exception' : missing ? 'partial' : 'approve');
  const [checked, setChecked] = useState(false);
  const reject = mode === 'reject',
    exception = mode === 'exception';
  return (
    <RecordForm
      {...props}
      disabled={!reject && !checked}
      label={
        reject
          ? 'ثبت رد رسید'
          : p.debtId
            ? 'تأیید پرداخت بدهی'
            : mode === 'partial'
              ? 'ثبت بدون تمدید'
              : 'تأیید و تمدید عضویت'
      }
      success="نتیجه بررسی ثبت شد."
      submit={async (d) => {
        const reason = str(d, 'reason') || undefined;
        const path = later
          ? '/students/' + p.studentId + '/periods'
          : '/payments/' + p.id + '/' + (exception ? 'partial' : mode);
        const body = later
          ? periodSchema.parse({ kind: 'exception', paymentId: p.id, reason })
          : reject
            ? rejectSchema.parse({ reason })
            : mode === 'approve'
              ? approveSchema.parse({ discount: amount(d, 'discount'), reason })
              : partialSchema.parse({ reason, exception });
        return api(path, { method: 'POST', csrfToken: props.csrfToken, body });
      }}
    >
      {!later && (
        <SelectField
          label="نتیجه بررسی"
          value={mode}
          onChange={(e) => {
            setMode(e.target.value);
            setChecked(false);
          }}
        >
          {!missing && (
            <option value="approve">{p.debtId ? 'تأیید پرداخت بدهی' : 'تأیید و تمدید'}</option>
          )}
          {missing > 0 && (
            <>
              <option value="partial">ناقص، بدون تمدید</option>
              <option value="approve">تأیید با تخفیف</option>
              <option value="exception">ناقص، تمدید استثنایی</option>
            </>
          )}
          <option value="reject">رد رسید</option>
        </SelectField>
      )}
      {missing > 0 && mode === 'approve' && <Discount value={missing} />}
      {(mode !== 'approve' || missing > 0) && (
        <Reason
          label={
            reject
              ? 'دلیل رد رسید'
              : exception
                ? 'دلیل تمدید استثنایی'
                : mode === 'approve'
                  ? 'دلیل تخفیف'
                  : 'توضیح پرداخت ناقص'
          }
        />
      )}
      {!reject && (
        <label className="verify-transfer">
          <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
          واریز را در حساب بانکی بررسی کردم.
        </label>
      )}
    </RecordForm>
  );
}

export function SettlementForm({ payment: p, ...props }: FormProps & { payment: Payment }) {
  const api = useCommand();
  const [requestId] = useState(() => crypto.randomUUID());
  const [checked, check] = useState(false);
  const balance = debtBalance(p);
  return (
    <RecordForm
      {...props}
      label="ثبت پرداخت بدهی"
      success="پرداخت بابت بدهی ثبت شد."
      disabled={!checked}
      submit={async (d) => {
        const body = settlementSchema.parse({
          requestId,
          expectedBalance: balance,
          method: str(d, 'method'),
          amount: amount(d),
          trackingNo: str(d, 'trackingNo'),
          paidAt: fromJalaliInput(str(d, 'paidAt')),
        });
        if (body.amount > balance) throw Error('مبلغ از ماندهٔ بدهی بیشتر است.');
        return api('/payments/' + p.id + '/settle', {
          method: 'POST',
          csrfToken: props.csrfToken,
          body,
        });
      }}
    >
      <strong>
        {p.studentName} · {formatPersianDate(p.paidAt)}
      </strong>
      <p>ماندهٔ بدهی {formatToman(balance)}</p>
      <p className="bill-hint">
        {p.period
          ? 'این دوره قبلاً تمدید شده است. تاریخ عضویت تغییر نمی‌کند.'
          : 'پس از تسویهٔ کامل، همین دوره فعال می‌شود.'}
      </p>
      <DepositFields fee={balance} manual />
      <label className="verify-transfer">
        <input type="checkbox" checked={checked} onChange={(e) => check(e.target.checked)} />
        دریافت مبلغ را تأیید می‌کنم.
      </label>
    </RecordForm>
  );
}
