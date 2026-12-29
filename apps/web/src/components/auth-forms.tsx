'use client';
import { toast } from 'sonner';
import { useCommand } from '@/store/commands';
import { ValidatedForm } from './ui/form';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useSyncExternalStore, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, KeyRound, Smartphone, LockKeyhole, Check } from 'lucide-react';
import type { AuthResponse } from '@zfr/shared';
import { loginSchema, changePasswordSchema, otpRequestSchema, otpVerifySchema } from '@zfr/shared';
import { ApiError } from '@/lib/api';
import { Button } from './ui/button';
import { Field } from './ui/field';

const destination = (session: AuthResponse) =>
  session.user.mustChangePassword
    ? '/change-password'
    : session.user.role === 'student'
      ? '/student'
      : '/coach';
const subscribe = () => () => {};
// SSR forms stay disabled until handlers are attached; POST is also a safe fallback.
function useHydrated() {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
function ErrorMessage({ message }: { message: string }) {
  return message ? (
    <div className="form-error" role="alert">
      {message}
    </div>
  ) : null;
}
const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : 'خطایی رخ داد. دوباره تلاش کنید.';
export function LoginForm() {
  const api = useCommand();
  const ready = useHydrated();
  const router = useRouter(),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    const data = Object.fromEntries(new FormData(event.currentTarget));
    const parsed = loginSchema.safeParse(data);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'اطلاعات را بررسی کنید.');
      return;
    }
    setBusy(true);
    try {
      const session = await api<AuthResponse>('/auth/login', { method: 'POST', body: parsed.data });
      router.replace(destination(session));
      router.refresh();
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  }
  return (
    <ValidatedForm method="post" onSubmit={submit} className="auth-form">
      <fieldset disabled={!ready || busy}>
        <Field
          label="شماره موبایل"
          name="mobile"
          type="tel"
          dir="ltr"
          inputMode="tel"
          autoComplete="username"
          placeholder="۰۹۱۲ ۳۴۵ ۶۷۸۹"
          required
          icon={<Smartphone size={20} />}
        />
        <Field
          label="رمز عبور"
          name="password"
          type="password"
          autoComplete="current-password"
          placeholder="رمز عبور شما"
          required
          maxLength={128}
          icon={<KeyRound size={20} />}
        />
        <ErrorMessage message={error} />
        <Button variant="accent" loading={busy} className="full-width" type="submit">
          {busy ? (
            'در حال ورود…'
          ) : (
            <>
              ورود به حساب
              <ArrowLeft size={20} />
            </>
          )}
        </Button>
        <Link href="/login/otp" className="text-link">
          ورود با کد پیامکی
        </Link>
        <Link href="/forgot-password" className="forgot-link">
          رمز را فراموش کرده‌ام
        </Link>
      </fieldset>
    </ValidatedForm>
  );
}
function PasswordMeter({ password }: { password: string }) {
  const checks = [
    password.length >= 12,
    /\p{L}/u.test(password),
    /\p{N}/u.test(password),
    /[^\p{L}\p{N}\s]/u.test(password),
  ];
  return (
    <div className="password-meter">
      <div className="barbell" aria-hidden="true">
        <span className="barbell-bar" />
        {[...checks].reverse().map((ok, i) => (
          <i key={`r${i}`} className={ok ? 'filled' : ''} style={{ height: 24 + i * 12 }} />
        ))}
        <span className="barbell-space" />
        {checks.map((ok, i) => (
          <i key={i} className={ok ? 'filled' : ''} style={{ height: 60 - i * 12 }} />
        ))}
      </div>
      <p>{password.length >= 12 ? 'طول رمز مناسب است' : 'حداقل ۱۲ نویسه برای رمز شما'}</p>
      <div className="password-checks">
        {['۱۲ نویسه', 'حرف', 'عدد', 'نشانه'].map((label, i) => (
          <span key={label} className={checks[i] ? 'checked' : ''}>
            {checks[i] && <Check size={12} />}
            {label}
          </span>
        ))}
      </div>
    </div>
  );
}
export function ChangePasswordForm({ session }: { session: AuthResponse }) {
  const api = useCommand();
  const ready = useHydrated();
  const router = useRouter(),
    [password, setPassword] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    const form = Object.fromEntries(new FormData(event.currentTarget));
    const parsed = changePasswordSchema.safeParse(form);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'اطلاعات را بررسی کنید.');
      return;
    }
    if (form.confirmPassword !== form.newPassword) {
      setError('تکرار رمز یکسان نیست.');
      return;
    }
    setBusy(true);
    try {
      const result = await api<AuthResponse>('/auth/change-password', {
        method: 'POST',
        body: parsed.data,
        csrfToken: session.csrfToken,
      });
      router.replace(destination(result));
      router.refresh();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) router.replace('/login');
      setError(messageOf(e));
      setBusy(false);
    }
  }
  return (
    <ValidatedForm method="post" className="auth-form" onSubmit={submit}>
      <fieldset disabled={!ready || busy}>
        <PasswordMeter password={password} />
        <Field
          label={session.user.mustChangePassword ? 'رمز موقت' : 'رمز فعلی'}
          name="currentPassword"
          maxLength={128}
          type="password"
          autoComplete="current-password"
          required
        />
        <Field
          label="رمز جدید"
          name="newPassword"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="new-password"
          minLength={12}
          maxLength={128}
          required
          hint="یک عبارت طولانی و به‌یادماندنی انتخاب کنید."
        />
        <Field
          label="تکرار رمز جدید"
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          minLength={12}
          maxLength={128}
          required
        />
        <ErrorMessage message={error} />
        <Button type="submit" variant="accent" loading={busy}>
          {busy ? 'در حال ذخیره…' : 'ذخیره و ورود'}
          <ArrowLeft size={20} />
        </Button>
      </fieldset>
    </ValidatedForm>
  );
}
export function ForgotPasswordForm() {
  const api = useCommand();
  const ready = useHydrated();
  const [mobile, setMobile] = useState(''),
    [step, setStep] = useState<'mobile' | 'code' | 'done'>('mobile'),
    [password, setPassword] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    const form = Object.fromEntries(new FormData(event.currentTarget));
    const parsed =
      step === 'mobile'
        ? otpRequestSchema.safeParse({ mobile })
        : otpVerifySchema.safeParse({ mobile, code: form.code, newPassword: password });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'اطلاعات را بررسی کنید.');
      return;
    }
    if (step === 'code' && form.confirmPassword !== password) {
      setError('تکرار رمز یکسان نیست.');
      return;
    }
    setBusy(true);
    try {
      await api(`/auth/otp/${step === 'mobile' ? 'request' : 'verify'}`, {
        method: 'POST',
        body: parsed.data,
      });
      setStep(step === 'mobile' ? 'code' : 'done');
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }
  if (step === 'done')
    return (
      <div className="auth-form">
        <span className="icon-tile accent">
          <Check />
        </span>
        <h2>رمز جدید آماده است</h2>
        <p className="muted">با رمز جدید وارد حساب خود شوید.</p>
        <Button asChild variant="accent">
          <Link href="/login">
            بازگشت به ورود
            <ArrowLeft size={20} />
          </Link>
        </Button>
      </div>
    );
  return (
    <ValidatedForm method="post" className="auth-form" onSubmit={submit}>
      <fieldset disabled={!ready || busy}>
        {step === 'mobile' ? (
          <Field
            label="شماره موبایل"
            name="mobile"
            type="tel"
            inputMode="tel"
            dir="ltr"
            autoComplete="tel"
            value={mobile}
            onChange={(e) => setMobile(e.target.value)}
            required
            hint="همان شماره‌ای که مربی ثبت کرده است."
            icon={<Smartphone size={20} />}
          />
        ) : (
          <>
            <p className="muted">
              اگر حساب شما فعال باشد، کد برای <b dir="ltr">{mobile}</b> ارسال می‌شود. اعتبار کد ۲
              دقیقه است.
            </p>
            <Field
              label="کد پیامکی"
              name="code"
              inputMode="numeric"
              dir="ltr"
              autoComplete="one-time-code"
              minLength={4}
              maxLength={8}
              required
            />
            <Field
              label="رمز جدید"
              name="newPassword"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
              minLength={12}
              maxLength={128}
              required
            />
            <Field
              label="تکرار رمز جدید"
              name="confirmPassword"
              type="password"
              autoComplete="new-password"
              minLength={12}
              maxLength={128}
              required
            />
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setStep('mobile');
                setError('');
              }}
            >
              ویرایش شماره یا دریافت دوباره
            </Button>
          </>
        )}
        <ErrorMessage message={error} />
        <Button type="submit" variant="accent" loading={busy}>
          {busy ? 'لطفاً صبر کنید…' : step === 'mobile' ? 'دریافت کد تأیید' : 'ثبت رمز جدید'}
          <LockKeyhole size={18} />
        </Button>
        <Link href="/login" className="text-link">
          <ArrowRight size={16} />
          بازگشت به ورود
        </Link>
      </fieldset>
    </ValidatedForm>
  );
}

export function OtpLoginForm() {
  const api = useCommand();
  const router = useRouter(),
    ready = useHydrated();
  const [mobile, setMobile] = useState(''),
    [step, setStep] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  return (
    <ValidatedForm
      className="auth-form"
      method="post"
      onSubmit={async (e) => {
        const code = String(new FormData(e.currentTarget).get('code') || '');
        setError('');
        setBusy(true);
        try {
          if (!step) {
            await api('/auth/otp/request', { method: 'POST', body: { mobile, purpose: 'login' } });
            toast.success('کد ورود ارسال شد.', { id: 'otp-send' });
            setStep(true);
          } else {
            const s = await api<AuthResponse>('/auth/otp/verify', {
              method: 'POST',
              body: { mobile, code, purpose: 'login' },
            });
            router.replace(destination(s));
            router.refresh();
          }
        } catch (e) {
          const missing = e instanceof ApiError && e.code === 'NOT_ENROLLED';
          if (missing) setStep(false);
          toast.error(missing ? 'با این شماره ثبت نشده‌اید یا حسابتان فعال نیست.' : messageOf(e), {
            id: 'otp-send',
          });
          setError(messageOf(e));
        } finally {
          setBusy(false);
        }
      }}
    >
      <fieldset disabled={busy || !ready}>
        {step ? (
          <>
            <p className="muted">کد پیامکی را وارد کنید. این کد تا ۲ دقیقه اعتبار دارد.</p>
            <Field
              label="کد پیامکی"
              name="code"
              required
              inputMode="numeric"
              autoComplete="one-time-code"
              dir="ltr"
              minLength={4}
              maxLength={8}
            />
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setStep(false);
                setError('');
                toast.dismiss('otp-send');
              }}
            >
              ویرایش شماره یا دریافت دوباره
            </Button>
          </>
        ) : (
          <Field
            label="شماره موبایل"
            name="mobile"
            required
            type="tel"
            dir="ltr"
            value={mobile}
            onChange={(e) => {
              setMobile(e.target.value);
              if (error) {
                setError('');
                toast.dismiss('otp-send');
              }
            }}
          />
        )}
        <ErrorMessage message={error} />
        <Button type="submit" variant="accent" loading={busy}>
          {step ? 'تأیید و ورود' : 'دریافت کد ورود'}
        </Button>
        <Link href="/login" className="text-link">
          ورود با رمز عبور
        </Link>
      </fieldset>
    </ValidatedForm>
  );
}
