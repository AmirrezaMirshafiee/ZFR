import { requireSession } from '@/lib/auth';
import { AuthCard } from '@/components/auth-card';
import { ChangePasswordForm } from '@/components/auth-forms';
export const metadata = { title: 'تغییر رمز' };
export default async function ChangePasswordPage() {
  const session = await requireSession(undefined, true);
  return (
    <AuthCard
      eyebrow="امنیت حساب"
      title="رمز خودتان را بسازید"
      description={
        session.user.mustChangePassword
          ? 'رمز موقت فقط برای شروع بود. ادامه مسیر با رمز شخصی شماست.'
          : 'پس از تغییر رمز، نشست‌های قبلی حساب بسته می‌شوند.'
      }
    >
      <ChangePasswordForm session={session} />
    </AuthCard>
  );
}
