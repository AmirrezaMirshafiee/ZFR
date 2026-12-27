import { StudentVersion } from '@/components/training/views';
import { requireSession } from '@/lib/auth';
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireSession('student');
  return <StudentVersion id={(await params).id} />;
}
