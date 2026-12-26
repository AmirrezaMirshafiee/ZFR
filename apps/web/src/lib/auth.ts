import 'server-only';
import { cookies } from 'next/headers';
import { redirect, notFound } from 'next/navigation';
import type { AuthResponse, Role } from '@zfr/shared';
export async function getSession(): Promise<AuthResponse | null> {
  const token = (await cookies()).get('zfr_session');
  if (!token) return null;
  const response = await fetch(
    `${process.env.API_INTERNAL_URL || 'http://127.0.0.1:4000'}/api/v1/auth/me`,
    { headers: { Cookie: `zfr_session=${token.value}` }, cache: 'no-store' },
  );
  if (response.status === 401) return null;
  if (!response.ok) throw new Error('سرویس حساب در دسترس نیست. دوباره تلاش کنید.');
  return response.json();
}
export function homeFor(role: Role) {
  return role === 'student' ? '/student' : '/coach';
}
export async function requireSession(role?: 'coach' | 'student', allowTemporary = false) {
  const session = await getSession();
  if (!session) redirect('/login');
  if (!allowTemporary && session.user.mustChangePassword) redirect('/change-password');
  if (role === 'student' && session.user.role !== 'student') redirect('/coach');
  if (role === 'coach' && session.user.role === 'student') redirect('/student');
  return session;
}
export async function requireCoach() {
  const session = await requireSession('coach');
  if (session.user.role !== 'coach') notFound();
  return session;
}
export async function serverApi<T>(path: string): Promise<T> {
  const token = (await cookies()).get('zfr_session');
  if (!token) redirect('/login');
  const response = await fetch(
    `${process.env.API_INTERNAL_URL || 'http://127.0.0.1:4000'}/api/v1${path}`,
    { headers: { Cookie: `zfr_session=${token.value}` }, cache: 'no-store' },
  );
  if (response.status === 401) redirect('/login');
  if (response.status === 404) notFound();
  if (!response.ok) throw new Error('دریافت اطلاعات انجام نشد. دوباره تلاش کنید.');
  return response.json();
}
