import { requireCoach } from '@/lib/auth';
import { Payments } from '@/components/billing/payments';
export const metadata = { title: 'بررسی پرداخت‌ها' };
export default async function Page() {
  const { csrfToken } = await requireCoach();
  return <Payments csrfToken={csrfToken} self={false} />;
}
