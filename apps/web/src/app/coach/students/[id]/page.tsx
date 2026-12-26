import type { Student } from '@zfr/shared';
import { requireCoach, serverApi } from '@/lib/auth';
import { StudentDetail } from '@/components/students/profile';
export const metadata = { title: 'پروفایل شاگرد' };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireCoach();
  const { id } = await params;
  const student = await serverApi<Student>(`/students/${encodeURIComponent(id)}`);
  return <StudentDetail key={student.id} initial={student} csrfToken={session.csrfToken} />;
}
