import { StudentPrograms } from '@/components/training/views';
import { requireSession } from '@/lib/auth';
export default async function Page() {
  await requireSession('student');
  return <StudentPrograms />;
}
