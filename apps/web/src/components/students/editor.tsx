'use client';
import { useState, useSyncExternalStore, useId, type FormEvent, type ComponentProps } from 'react';
import Link from 'next/link';
import { Copy, Check, ArrowLeft } from 'lucide-react';
import { toast } from 'sonner';
import {
  createStudentSchema,
  updateStudentSchema,
  updateSelfProfileSchema,
  fromJalaliInput,
  latinDigits,
  tomanToRial,
  type Student,
  type StudentCredentials,
} from '@zfr/shared';
import { ValidatedForm, useFieldBinding } from '../ui/form';
import { api, ApiError } from '@/lib/api';
import { Field } from '../ui/field';
import { JalaliDateField } from '../ui/jalali-date-field';
import { Button } from '../ui/button';
const subscribe = () => () => {};
export function SelectField({
  label,
  children,
  ...props
}: ComponentProps<'select'> & { label: string }) {
  const id = useId();
  const { binding, validationError } = useFieldBinding(props);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select
        id={id}
        className="select-input"
        {...props}
        {...binding}
        onChange={(e) => {
          void binding.onChange?.(e);
          props.onChange?.(e);
        }}
        aria-invalid={Boolean(validationError)}
      >
        {children}
      </select>
      {validationError && (
        <span className="error-text" role="alert">
          {validationError}
        </span>
      )}
    </div>
  );
}
export function TextAreaField({ label, ...props }: ComponentProps<'textarea'> & { label: string }) {
  const id = useId();
  const { binding, validationError } = useFieldBinding(props);
  return (
    <div className="field span-2">
      <label htmlFor={id}>{label}</label>
      <textarea
        className="select-input"
        id={id}
        {...props}
        {...binding}
        onChange={(e) => {
          void binding.onChange?.(e);
          props.onChange?.(e);
        }}
        aria-invalid={Boolean(validationError)}
      />
      {validationError && (
        <span className="error-text" role="alert">
          {validationError}
        </span>
      )}
    </div>
  );
}
export function CredentialTicket({
  credentials,
  onDone,
}: {
  credentials: StudentCredentials;
  onDone?: () => void;
}) {
  const [copied, setCopied] = useState(false),
    [copying, setCopying] = useState(false);
  async function copy() {
    setCopying(true);
    try {
      await navigator.clipboard.writeText(credentials.temporaryPassword);
      setCopied(true);
    } catch {
      toast.error('کپی انجام نشد؛ رمز را انتخاب و کپی کنید.');
    } finally {
      setCopying(false);
    }
  }
  return (
    <section className="credential-result">
      <span className="icon-tile accent">
        <Check />
      </span>
      <h2>رمز ورود {credentials.student.name} آماده است</h2>
      <p className="muted">
        این رمز فقط همین‌جا نشان داده می‌شود. آن را در اختیار شاگرد قرار دهید.
      </p>
      <div className="credential-ticket">
        <span dir="ltr">{credentials.student.mobile}</span>
        <small>رمز موقت</small>
        <code dir="ltr" data-testid="temporary-password">
          {credentials.temporaryPassword}
        </code>
        <Button variant="accent" loading={copying} onClick={copy}>
          <Copy size={18} />
          {copied ? 'کپی شد' : 'کپی رمز'}
        </Button>
      </div>
      <p className="muted">شاگرد در اولین ورود رمز خودش را می‌سازد.</p>
      {onDone ? (
        <Button onClick={onDone}>متوجه شدم</Button>
      ) : (
        <Button asChild>
          <Link href={`/coach/students/${credentials.student.id}`}>
            رفتن به پروفایل
            <ArrowLeft size={18} />
          </Link>
        </Button>
      )}
    </section>
  );
}
export function StudentEditor({
  student,
  csrfToken,
  self = false,
  onSaved,
}: {
  student?: Student;
  csrfToken: string;
  self?: boolean;
  onSaved?: (student: Student) => void;
}) {
  const ready = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [credentials, setCredentials] = useState<StudentCredentials | null>(null);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    try {
      const values = Object.fromEntries(new FormData(event.currentTarget));
      const number = (key: string) =>
        String(values[key] ?? '').trim()
          ? Number(latinDigits(String(values[key])).replace(/[,٬]/g, '').replace(/٫/g, '.'))
          : null;
      const fee = number('fee');
      if (!self && fee !== null && (!Number.isSafeInteger(fee) || fee < 0)) {
        setError('شهریه را به تومان و به صورت عدد صحیحِ صفر یا بیشتر وارد کنید.');
        return;
      }
      const body = {
        name: values.name,
        birthDate: fromJalaliInput(String(values.birthDate ?? '')),
        goal: values.goal,
        limitations: values.limitations,
        heightCm: number('heightCm'),
        weightKg: number('weightKg'),
        ...(!self
          ? {
              mobile: values.mobile,
              type: values.type,
              level: values.level,
              feeOverride: fee === null ? null : tomanToRial(fee),
              defaultDuration: number('defaultDuration'),
            }
          : {}),
        ...(student ? { revision: student.revision } : {}),
      };
      const schema = !student
        ? createStudentSchema
        : self
          ? updateSelfProfileSchema
          : updateStudentSchema;
      const parsed = schema.safeParse(body);
      if (!parsed.success) {
        setError(parsed.error.issues[0]?.message ?? 'اطلاعات را بررسی کنید.');
        return;
      }
      setBusy(true);
      if (!student)
        setCredentials(
          await api<StudentCredentials>('/students', {
            method: 'POST',
            body: parsed.data,
            csrfToken,
          }),
        );
      else {
        const result = await api<Student>(self ? '/me/profile' : `/students/${student.id}`, {
          method: 'PATCH',
          body: parsed.data,
          csrfToken,
        });
        toast.success('اطلاعات ذخیره شد.');
        onSaved?.(result);
      }
    } catch (e) {
      setError(
        e instanceof ApiError && e.fields
          ? Object.values(e.fields).flat()[0] || e.message
          : e instanceof Error
            ? e.message
            : 'ذخیره انجام نشد.',
      );
    } finally {
      setBusy(false);
    }
  }
  if (credentials) return <CredentialTicket credentials={credentials} />;
  return (
    <ValidatedForm method="post" onSubmit={submit} className="student-form">
      <fieldset disabled={!ready || busy}>
        <div className="form-grid">
          <Field
            label="نام و نام خانوادگی"
            name="name"
            defaultValue={student?.name}
            required
            minLength={2}
            maxLength={100}
            autoComplete="name"
          />
          {!self && (
            <Field
              label="شماره موبایل"
              name="mobile"
              maxLength={20}
              defaultValue={student?.mobile}
              required
              dir="ltr"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
            />
          )}
          {!self && (
            <>
              <SelectField
                label="نوع همکاری"
                name="type"
                defaultValue={student?.type || 'in_person'}
              >
                <option value="in_person">حضوری</option>
                <option value="online">آنلاین</option>
              </SelectField>
              <SelectField
                label="سطح تمرین"
                name="level"
                defaultValue={student?.level || 'beginner'}
              >
                <option value="beginner">مبتدی</option>
                <option value="intermediate">متوسط</option>
                <option value="advanced">پیشرفته</option>
              </SelectField>
            </>
          )}
          <JalaliDateField
            label="تاریخ تولد (شمسی)"
            name="birthDate"
            defaultValue={student?.birthDate ?? null}
          />
          <Field
            label="هدف تمرین"
            name="goal"
            defaultValue={student?.goal}
            maxLength={500}
            placeholder="مثلاً افزایش قدرت"
          />
          <Field
            label="قد (سانتی‌متر)"
            name="heightCm"
            maxLength={12}
            defaultValue={student?.heightCm ?? ''}
            inputMode="decimal"
            hint="اختیاری"
          />
          <Field
            label="وزن (کیلوگرم)"
            name="weightKg"
            maxLength={12}
            defaultValue={student?.weightKg ?? ''}
            inputMode="decimal"
            hint="اختیاری"
          />
          {!self && (
            <>
              <Field
                label="شهریه اختصاصی (تومان)"
                name="fee"
                maxLength={11}
                defaultValue={student?.feeOverride == null ? '' : student.feeOverride / 10}
                inputMode="numeric"
                hint="خالی یعنی استفاده از شهریه عمومی؛ این فیلد عضویت را فعال نمی‌کند."
              />
              <Field
                label="مدت پیش‌فرض (ماه شمسی)"
                name="defaultDuration"
                required
                defaultValue={student?.defaultDuration ?? 1}
                inputMode="numeric"
                hint="۱ تا ۲۴ ماه؛ برای دوره‌های آینده"
              />
            </>
          )}
          <TextAreaField
            label="آسیب‌دیدگی یا محدودیت"
            name="limitations"
            defaultValue={student?.limitations}
            rows={3}
            maxLength={2000}
            placeholder="نکاتی که باید هنگام برنامه‌ریزی تمرین در نظر گرفته شوند…"
          />
        </div>
        {error && (
          <div role="alert" className="form-error">
            {error}
          </div>
        )}
        <div className="form-actions">
          <Button variant="accent" type="submit" loading={busy}>
            {busy ? 'در حال ذخیره…' : student ? 'ذخیره تغییرات' : 'ثبت و ساخت رمز'}
          </Button>
          {!student && (
            <Button asChild variant="ghost">
              <Link href="/coach/students">انصراف</Link>
            </Button>
          )}
        </div>
      </fieldset>
    </ValidatedForm>
  );
}
