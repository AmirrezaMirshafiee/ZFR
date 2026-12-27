import { Programs } from '@/components/training/programs';
import { requireCoach } from '@/lib/auth';
export default async function Page() {
  const session = await requireCoach();
  return <Programs csrfToken={session.csrfToken} />;
}
