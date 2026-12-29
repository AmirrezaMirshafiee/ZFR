import Link from 'next/link';
import { requireCoach, serverApi } from '@/lib/auth';
import { StudentEditor } from '@/components/students/editor';
export const metadata = { title: 'شاگرد جدید' };
export default async function Page() {
  const session = await requireCoach();
  const { defaultDuration } = await serverApi<{ defaultDuration: number }>('/settings/studio');
  return (
    <>
      <div className="profile-breadcrumb">
        <Link href="/coach/students">بازگشت به شاگردان</Link>
      </div>
      <div className="page-heading">
        <div>
          <span className="eyebrow">آغاز یک مسیر تازه</span>
          <h1>شاگرد جدید</h1>
          <p className="muted">پس از ثبت، رمز ورود موقت ساخته می‌شود.</p>
        </div>
      </div>
      <section className="card editor-card">
        <StudentEditor defaultDuration={defaultDuration} csrfToken={session.csrfToken} />
      </section>
    </>
  );
}
