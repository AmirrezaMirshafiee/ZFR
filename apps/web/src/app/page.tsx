import { redirect } from 'next/navigation';
import { getSession, homeFor } from '@/lib/auth';
export default async function Page() {
  const session = await getSession();
  redirect(
    session
      ? session.user.mustChangePassword
        ? '/change-password'
        : homeFor(session.user.role)
      : '/login',
  );
}
