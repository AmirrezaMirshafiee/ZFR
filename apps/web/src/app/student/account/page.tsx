import { requireSession, serverApi } from '@/lib/auth';
import type { Student } from '@zfr/shared';
import { StudentDetail } from '@/components/students/profile';
import { AccountCard } from '@/components/panel-shell';
export const metadata = { title: 'حساب من' };
export default async function Page() {
  const session = await requireSession('student');
  const student = await serverApi<Student>('/me/profile');
  return (
    <>
      <div className="page-heading">
        <h1>حساب من</h1>
      </div>
      <StudentDetail key={student.id} initial={student} csrfToken={session.csrfToken} self />
      <div className="account-section">
        <AccountCard session={session} />
      </div>
    </>
  );
}
