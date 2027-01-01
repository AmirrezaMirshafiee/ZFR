import { requireCoach } from '@/lib/auth';
import { Payments } from '@/components/billing/payments';
export const metadata = { title: 'بررسی پرداخت‌ها' };
export default async function Page({ searchParams }: { searchParams: Promise<{ debt?: string }> }) {
  const debt = (await searchParams).debt;
  const { csrfToken } = await requireCoach();
  return (
    <Payments
      key={debt}
      debt={debt && /^[a-f0-9]{24}$/.test(debt) ? debt : undefined}
      csrfToken={csrfToken}
      self={false}
    />
  );
}
