import { redirect } from 'next/navigation';
import { studentListSchema, type StudentList } from '@zfr/shared';
import { requireCoach, serverApi } from '@/lib/auth';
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
  const params = new URLSearchParams(
    Object.entries(query).map(([key, value]) => [key, String(value)]),
  );
  const data = await serverApi<StudentList>(`/students?${params}`);
  return <StudentsList data={data} query={query} />;
}
