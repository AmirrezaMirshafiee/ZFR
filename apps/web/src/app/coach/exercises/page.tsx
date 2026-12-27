import { ExerciseBank } from '@/components/training/exercises';
import { requireCoach } from '@/lib/auth';
export default async function Page() {
  const session = await requireCoach();
  return <ExerciseBank csrfToken={session.csrfToken} />;
}
