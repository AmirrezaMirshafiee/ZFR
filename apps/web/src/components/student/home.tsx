'use client';
import Image from 'next/image';
import Link from 'next/link';
import {
  ArrowLeft,
  Bell,
  Coffee,
  CreditCard,
  Dumbbell,
  LockKeyhole,
  CalendarDays,
  ChartNoAxesCombined,
} from 'lucide-react';
import {
  formatPersianDate,
  membershipLabels,
  paymentLabels,
  type StudentDashboard,
} from '@zfr/shared';
import { panelApi, resource } from '@/store/data';
import { LoadState } from '../training/common';
import { Button } from '../ui/button';

const n = (x: number) => x.toLocaleString('fa-IR');
export function LockedProgram({ payment }: { payment: StudentDashboard['payment'] }) {
  const pending = payment?.status === 'pending';
  const rejected = payment?.status === 'rejected';
  const partial = payment?.status === 'partial' && !payment.extended;
  return (
    <aside className="card locked-plan">
      <span className="icon-tile small">
        <LockKeyhole size={19} />
      </span>
      <div>
        <h3>برنامه جدید قفل است</h3>
        <p className="muted">
          {pending
            ? 'رسید در صف بررسی است. پس از تأیید مربی، دسترسی باز می‌شود.'
            : rejected
              ? 'رسید رد شد. قبل از واریز دوباره، دلیل رد را بخوانید و رسید را اصلاح کنید.'
              : partial
                ? 'پرداخت ناقص ثبت شده است. از بخش پرداخت، رسید تسویه بدهی را بفرستید.'
                : 'برای باز شدن برنامه جدید، عضویت خود را تمدید کنید.'}
        </p>
        <Link className="text-link" href="/student/payments">
          {pending
            ? 'پیگیری رسید'
            : rejected
              ? 'بررسی دلیل رد'
              : partial
                ? 'جزئیات پرداخت'
                : 'تمدید عضویت'}{' '}
          <ArrowLeft size={16} />
        </Link>
      </div>
    </aside>
  );
}
function TermRing({ term }: { term: StudentDashboard['membership'] }) {
  const progress = term.total ? Math.min(1, term.remaining / term.total) : 0;
  return (
    <Link className="card term-ring" href="/student/payments">
      <div className="days-ring" aria-hidden="true">
        <svg viewBox="0 0 84 84">
          <circle cx="42" cy="42" r="37" />
          <circle
            cx="42"
            cy="42"
            r="37"
            pathLength="100"
            strokeDasharray={progress * 100 + ' 100'}
          />
        </svg>
        <strong>{n(term.remaining)}</strong>
        <small>روز مانده</small>
      </div>
      <div>
        <h3>
          {term.status === 'frozen'
            ? 'عضویت فریز شده'
            : term.status === 'none'
              ? 'بدون عضویت'
              : term.status === 'expiring'
                ? 'نزدیک پایان دوره'
                : term.kind === 'free'
                  ? 'عضویت رایگان'
                  : 'عضویت ' + membershipLabels[term.status]}
        </h3>
        <p className="muted">
          {term.through
            ? (term.status === 'expired' ? 'پایان دوره ' : 'اعتبار تا ') +
              formatPersianDate(term.through)
            : 'هنوز دوره‌ای ثبت نشده است.'}
        </p>
        <span className="text-link">
          {term.resumeDate
            ? 'بازگشت ' + formatPersianDate(term.resumeDate)
            : term.remaining
              ? n(term.remaining) + ' روز تا پایان'
              : 'مشاهده شرایط دوره'}{' '}
          <ArrowLeft size={15} />
        </span>
      </div>
    </Link>
  );
}
export function StudentHome({ name }: { name: string }) {
  const r = resource(panelApi.useDashboardQuery(undefined, { refetchOnMountOrArgChange: true }));
  if (!r.data) return <LoadState shape="dashboard" error={r.error} reload={r.reload} />;
  const { membership: term, payment, active, notices, locked, resume } = r.data;
  const day = active?.day;
  const pending = payment?.status === 'pending';
  return (
    <div className="student-home">
      <div className="page-heading">
        <div>
          <span className="eyebrow">خوش برگشتی</span>
          <h1>
            سلام، {name}
            <span className="orange">.</span>
          </h1>
        </div>
        <Link href="/student/programs" className="text-link">
          آرشیو <ArrowLeft size={16} />
        </Link>
      </div>
      <section className="student-hero today-workout">
        <Image
          src="/images/deadlift.jpg"
          alt=""
          fill
          sizes="(max-width: 760px) 100vw, 760px"
          priority
        />
        <div>
          <span>
            {day?.isRest ? (
              <Coffee size={17} />
            ) : day ? (
              <Dumbbell size={17} />
            ) : (
              <CalendarDays size={17} />
            )}
            {day?.isRest ? 'روز استراحت' : day ? 'تمرین امروز' : 'برنامه من'}
          </span>
          <div>
            <h2>
              {day?.title ||
                active?.title ||
                (term.resumeDate
                  ? 'عضویت فریز شده'
                  : locked
                    ? 'منتظر تمدید عضویت'
                    : 'منتظر شروع تمرین')}
            </h2>
            <p>
              {day
                ? active!.title + (day.isRest ? '' : ' · ' + n(day.count) + ' حرکت')
                : active
                  ? 'برای امروز جلسه‌ای زمان‌بندی نشده است.'
                  : term.resumeDate
                    ? 'از تاریخ ' +
                      formatPersianDate(term.resumeDate) +
                      ' می‌توانید تمرین را ثبت کنید.'
                    : locked
                      ? 'وضعیت پرداخت را در بخش تمدید ببینید.'
                      : 'جلسه‌های تمرین پس از انتشار و فعال شدن دوره اینجا نمایش داده می‌شوند.'}
            </p>
          </div>
          <Button asChild size="small" variant="accent">
            <Link href={active ? '/student/programs/' + active.id : '/student/programs'}>
              {day && !day.isRest
                ? 'مشاهده جلسه امروز'
                : active
                  ? 'مشاهده برنامه'
                  : 'برنامه‌های من'}
              <ArrowLeft size={18} />
            </Link>
          </Button>
        </div>
      </section>
      {resume && (
        <Link
          className="card run-resume"
          href={
            '/student/programs/' + resume.versionId + '?session=' + encodeURIComponent(resume.dayId)
          }
        >
          <Dumbbell size={21} />
          <div>
            <small>{resume.running ? 'در حال اجرا' : 'متوقف‌شده'}</small>
            <h3>{resume.title}</h3>
          </div>
          <span className="text-link">
            ادامه تمرین <ArrowLeft size={17} />
          </span>
        </Link>
      )}
      {term.resumeDate ? (
        <Link className="card freeze-banner" href="/student/payments#membership-freeze">
          عضویت تا روز بازگشت در {formatPersianDate(term.resumeDate)} فریز است. برنامه‌های قبلی قابل
          مشاهده‌اند. مدیریت فریز ←
        </Link>
      ) : (
        locked && <LockedProgram payment={payment} />
      )}
      <div className="student-metrics">
        <TermRing term={term} />
        <Link href="/student/payments" className="card last-payment">
          <span className="icon-tile small">
            <CreditCard size={21} />
          </span>
          <div>
            <h3>
              {!payment
                ? 'وضعیت پرداخت'
                : payment.free
                  ? 'دوره رایگان'
                  : payment.extended
                    ? 'تمدید با تأیید مربی'
                    : paymentLabels[payment.status]}
            </h3>
            <p className="muted">
              {!payment
                ? 'هنوز پرداختی ثبت نشده است.'
                : pending
                  ? 'رسید شما به مربی رسید.'
                  : payment.status === 'partial' && !payment.extended
                    ? 'از بخش پرداخت، رسید تسویه بدهی را بفرستید.'
                    : payment.reason || 'سوابق پرداخت و دوره‌های شما'}
            </p>
            <span className="text-link">
              {payment?.status === 'rejected'
                ? 'ارسال رسید جدید'
                : pending
                  ? 'پیگیری رسید'
                  : 'پرداخت و تمدید'}{' '}
              <ArrowLeft size={15} />
            </span>
          </div>
        </Link>
      </div>
      <Link className="card progress-shortcut" href="/student/account?tab=progress">
        <span className="icon-tile small">
          <ChartNoAxesCombined size={20} />
        </span>
        <span>
          <strong>روند پیشرفت</strong>
          <small>اندازه‌های بدن، عکس‌ها و رکوردهای تمرین</small>
        </span>
        <ArrowLeft size={18} />
      </Link>
      <section className="card recent-notices">
        <div>
          <h3>
            <Bell size={18} /> اعلان‌های اخیر
          </h3>
          <Link className="text-link" href="/student/notifications">
            مشاهده همه <ArrowLeft size={15} />
          </Link>
        </div>
        {notices.length ? (
          notices.map((notice) => (
            <Link
              key={notice.id}
              href={notice.type.startsWith('program.') ? '/student/programs' : '/student/payments'}
            >
              <span>{notice.message}</span>
              <small>
                {new Date(notice.createdAt).toLocaleDateString('fa-IR', {
                  timeZone: 'Asia/Tehran',
                  month: 'short',
                  day: 'numeric',
                })}
              </small>
            </Link>
          ))
        ) : (
          <p className="muted">اعلان تازه‌ای ندارید.</p>
        )}
      </section>
    </div>
  );
}
