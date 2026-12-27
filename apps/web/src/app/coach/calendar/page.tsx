import { Calendar } from '@/components/training/views';
import { requireCoach } from '@/lib/auth';
export default async function Page() {
  await requireCoach();
  return <Calendar />;
}
