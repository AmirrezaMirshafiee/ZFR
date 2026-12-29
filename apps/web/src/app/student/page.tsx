import { requireSession } from '@/lib/auth';
import { StudentHome } from '@/components/student/home';
export const metadata = { title: 'خانه شاگرد' };
export default async function StudentPage() {
  const { user } = await requireSession('student');
  return <StudentHome name={user.name} />;
}
