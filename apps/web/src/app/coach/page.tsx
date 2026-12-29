import Link from 'next/link';
import { ArrowUpLeft } from 'lucide-react';
import { requireSession } from '@/lib/auth';
import { CoachDashboard } from '@/components/management/dashboard';
export const metadata = { title: 'پنل مربی' };
export default async function CoachPage() {
  const { user } = await requireSession('coach');
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">تیم ظفر</span>
          <h1>
            سلام، {user.name}
            <span className="orange">.</span>
          </h1>
        </div>
        <Link className="badge blue" href="/coach/account">
          حساب من <ArrowUpLeft size={16} />
        </Link>
      </div>
      {user.role === 'coach' ? (
        <CoachDashboard />
      ) : (
        <p className="card">برای بررسی دسترسی‌ها به حساب خود بروید.</p>
      )}
    </>
  );
}
