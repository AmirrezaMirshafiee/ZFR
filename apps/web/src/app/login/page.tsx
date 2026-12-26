import { redirect } from 'next/navigation';
import { getSession, homeFor } from '@/lib/auth';
import { AuthCard } from '@/components/auth-card';
import { LoginForm } from '@/components/auth-forms';
export const metadata = { title: 'ورود' };
export default async function LoginPage() {
  const session = await getSession();
  if (session)
    redirect(session.user.mustChangePassword ? '/change-password' : homeFor(session.user.role));
  return (
    <AuthCard
      dark
      eyebrow="خوش برگشتید"
      title="برگرد سر تمرین"
      description="با شماره‌ای که مربی ثبت کرده وارد شوید."
    >
      <LoginForm />
    </AuthCard>
  );
}
