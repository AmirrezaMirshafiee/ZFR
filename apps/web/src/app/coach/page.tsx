import Link from 'next/link';
import Image from 'next/image';
import { ArrowUpLeft, Users, Dumbbell, CreditCard, ShieldCheck } from 'lucide-react';
import { requireSession } from '@/lib/auth';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/states';
export const metadata = { title: 'پنل مربی' };
export default async function CoachPage() {
  const { user } = await requireSession('coach');
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">شروع یک مسیر منظم</span>
          <h1>
            سلام، {user.name}
            <span className="orange">.</span>
          </h1>
          <p className="muted">اینجا فضای اختصاصی شما و شاگردانتان است.</p>
        </div>
        <span className="badge blue">
          <ShieldCheck size={15} />
          حساب فعال
        </span>
      </div>
      <section className="welcome-banner">
        <div>
          <span className="eyebrow">تمرکز روی چیزی که مهم است</span>
          <h2>
            همراه هر تمرین.
            <br />
            کنار هر شاگرد.
          </h2>
          <p>
            مسیرهای متفاوت، یک هدف مشترک:
            <br />
            هر روز کمی قوی‌تر.
          </p>
          <Button asChild variant="accent">
            <Link href="/coach/account">
              حساب من
              <ArrowUpLeft size={20} />
            </Link>
          </Button>
        </div>
        <div className="welcome-image">
          <Image
            src="/images/bells.jpg"
            alt="دمبل‌های باشگاه"
            fill
            sizes="(max-width: 760px) 100vw, 40vw"
            priority
          />
        </div>
      </section>
      <div className="section-heading">
        <h2>فضای کاری شما</h2>
        <span className="muted">همه‌چیز در یک نگاه</span>
      </div>
      <div className="feature-grid">
        {[
          { icon: Users, title: 'شاگردان', text: 'اطلاعات و مسیر هر شاگرد، در یک پروفایل.' },
          {
            icon: Dumbbell,
            title: 'برنامه‌های تمرینی',
            text: 'جایی برای برنامه‌ریزی دقیق هر جلسه.',
          },
          {
            icon: CreditCard,
            title: 'پرداخت و عضویت',
            text: 'سوابق پرداخت و دوره‌ها، همیشه در دسترس.',
          },
        ].map(({ icon: Icon, title, text }) => (
          <section key={title} className="card feature-card">
            <span className="icon-tile">
              <Icon />
            </span>
            <h3>{title}</h3>
            <p className="muted">{text}</p>
            {title === 'شاگردان' && user.role === 'coach' ? (
              <Link className="badge blue" href="/coach/students">
                مشاهده شاگردان <ArrowUpLeft size={14} />
              </Link>
            ) : title === 'برنامه‌های تمرینی' && user.role === 'coach' ? (
              <Link className="badge blue" href="/coach/programs">
                مشاهده برنامه‌ها <ArrowUpLeft size={14} />
              </Link>
            ) : title === 'پرداخت و عضویت' && user.role === 'coach' ? (
              <Link className="badge blue" href="/coach/payments">
                بررسی پرداخت‌ها <ArrowUpLeft size={14} />
              </Link>
            ) : (
              <span className="badge">به‌زودی</span>
            )}
          </section>
        ))}
      </div>
      <section className="card activity-card">
        <h2>فعالیت‌های اخیر</h2>
        <EmptyState title="آماده یک شروع تازه">
          فعالیت‌های باشگاه شما در این قسمت نمایش داده می‌شوند.
        </EmptyState>
      </section>
    </>
  );
}
