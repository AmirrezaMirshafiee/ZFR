import { StudentVersion } from '@/components/student/workout';
import { requireSession } from '@/lib/auth';
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireSession('student');
  return <StudentVersion id={(await params).id} />;
}
