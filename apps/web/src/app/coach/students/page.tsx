import { redirect } from 'next/navigation';
import { studentListSchema } from '@zfr/shared';
import { requireCoach } from '@/lib/auth';
import { StudentsList } from '@/components/students/list';
export const metadata = { title: 'شاگردان' };
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireCoach();
  const parsed = studentListSchema.safeParse(await searchParams);
  if (!parsed.success) redirect('/coach/students');
  const query = parsed.data;
  return <StudentsList query={query} />;
}
