import { Notifications } from '@/components/training/views';
import { requireCoach } from '@/lib/auth';
export default async function Page() {
  const { csrfToken } = await requireCoach();
  return <Notifications csrfToken={csrfToken} coach />;
}
