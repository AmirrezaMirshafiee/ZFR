import { MembershipSummary } from '@/components/billing/membership';
import Image from 'next/image';
import { ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import type { ProgramVersion } from '@zfr/shared';
import { Button } from '@/components/ui/button';
import { requireSession, serverApi } from '@/lib/auth';
import { EmptyState } from '@/components/ui/states';
export const metadata = { title: 'خانه شاگرد' };
export default async function StudentPage() {
  const { user } = await requireSession('student');
  const { items } = await serverApi<{ items: ProgramVersion[] }>('/me/programs');
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">خوش برگشتی</span>
          <h1>
            سلام، {user.name}
            <span className="orange">.</span>
          </h1>
          <p className="muted">یک قدم دیگر به نسخه قوی‌تر خودت.</p>
        </div>
      </div>
      <section className="student-hero">
        <Image
          src="/images/deadlift.jpg"
          alt="تمرین در باشگاه"
          fill
          sizes="(max-width: 760px) 100vw, 760px"
          priority
        />
        <div>
          <span className="badge">تیم ظفر</span>
          <h2>
            مسیر تو.
            <br />
            قدرت تو.
          </h2>
        </div>
      </section>
      <MembershipSummary studentId="me" />
      <section className="card">
        <div className="section-heading">
          <h2>برنامه من</h2>
          <span className="icon-tile small">
            <ShieldCheck size={20} />
          </span>
        </div>
        {items.length ? (
          <>
            <h3>{items[0]!.snapshot.title}</h3>
            <p className="muted">
              نسخه {items[0]!.number} · {items[0]!.coachName}
            </p>
            <Button asChild variant="accent">
              <Link href={`/student/programs/${items[0]!.id}`}>مشاهده برنامه</Link>
            </Button>
          </>
        ) : (
          <EmptyState title="منتظر شروع تمرین">
            برنامه‌ای برای نمایش در دسترس نیست. برای برنامه تمرینی و وضعیت دوره با مربی خود در
            ارتباط باشید.
          </EmptyState>
        )}
        <p>
          <Link className="text-link" href="/student/programs">
            همه برنامه‌ها و نسخه‌های قبلی
          </Link>
        </p>
      </section>
      <div className="student-note">
        <span className="orange">●</span>
        <p>پیوستگی در تمرین، از شدت آن مهم‌تر است.</p>
      </div>
    </>
  );
}
