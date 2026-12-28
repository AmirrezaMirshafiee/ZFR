import { requireSession } from '@/lib/auth';
import { Payments } from '@/components/billing/payments';
export const metadata = { title: 'تمدید عضویت' };
export default async function Page() {
  const { csrfToken } = await requireSession('student');
  return <Payments csrfToken={csrfToken} self={true} />;
}
