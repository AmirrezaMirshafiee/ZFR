import { StudentVersion } from '@/components/student/workout';
import { requireSession } from '@/lib/auth';
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { csrfToken } = await requireSession('student');
  return <StudentVersion csrfToken={csrfToken} id={(await params).id} />;
}
