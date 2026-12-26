import { AuthCard } from '@/components/auth-card';
import { ForgotPasswordForm } from '@/components/auth-forms';
export const metadata = { title: 'بازیابی رمز' };
export default function ForgotPasswordPage() {
  return (
    <AuthCard
      eyebrow="بازیابی حساب"
      title="دوباره برگرد به مسیر"
      description="برای ساخت رمز جدید، شماره موبایل حساب خود را وارد کنید."
    >
      <ForgotPasswordForm />
    </AuthCard>
  );
}
