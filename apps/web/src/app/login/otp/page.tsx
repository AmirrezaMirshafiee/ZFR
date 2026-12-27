import { OtpLoginForm } from '@/components/auth-forms';
import { AuthCard } from '@/components/auth-card';
export const metadata = { title: 'ورود با پیامک' };
export default function Page() {
  return (
    <AuthCard
      title="ورود با کد پیامکی"
      eyebrow="تیم ظفر"
      description="کد ورود به شماره ثبت‌شده شما ارسال می‌شود."
    >
      <OtpLoginForm />
    </AuthCard>
  );
}
