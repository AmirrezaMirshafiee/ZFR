import { Notifications } from '@/components/training/views';
import { requireSession } from '@/lib/auth';
export default async function Page() {
  const { csrfToken } = await requireSession('student');
  return <Notifications csrfToken={csrfToken} />;
}
