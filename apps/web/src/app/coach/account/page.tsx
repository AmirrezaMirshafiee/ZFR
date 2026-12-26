import { requireSession } from '@/lib/auth';
import { AccountCard } from '@/components/panel-shell';
export const metadata = { title: 'حساب من' };
export default async function Page() {
  const session = await requireSession('coach');
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">اطلاعات و امنیت</span>
          <h1>حساب من</h1>
        </div>
      </div>
      <AccountCard session={session} />
    </>
  );
}
