import { requireCoach } from '@/lib/auth';
import { Studio } from '@/components/management/studio';
export const metadata = { title: 'تنظیمات تیم' };
export default async function Page() {
  const { csrfToken } = await requireCoach();
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">تیم ظفر</span>
          <h1>
            تنظیمات تیم<span className="orange">.</span>
          </h1>
        </div>
      </div>
      <Studio csrfToken={csrfToken} />
    </>
  );
}
