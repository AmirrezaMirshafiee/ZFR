import { ProgramBuilder } from '@/components/training/builder';
import { requireCoach } from '@/lib/auth';
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireCoach();
  return <ProgramBuilder id={(await params).id} csrfToken={session.csrfToken} />;
}
