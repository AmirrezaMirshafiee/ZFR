'use client';
import { FreezePanel } from './freeze';
import Link from 'next/link';
import { CalendarDays, ArrowLeft } from 'lucide-react';
import { formatPersianDate, membershipLabels, type Membership } from '@zfr/shared';
import { panelApi, resource } from '@/store/data';
import { LoadState } from '../training/common';

export function MembershipStatus({ info }: { info: Membership }) {
  return (
    <div className="term-info">
      <div>
        <span className="icon-tile small">
          <CalendarDays size={20} />
        </span>
        <strong>وضعیت عضویت</strong>
      </div>
      <span className={'bill-status ' + info.status}>{membershipLabels[info.status]}</span>
      <p className="muted">
        {info.through
          ? (info.status === 'expired' ? 'پایان دوره قبلی' : 'اعتبار تا') +
            ' ' +
            formatPersianDate(info.through)
          : 'هنوز دوره‌ای ثبت نشده است.'}
      </p>
      {info.pending && <span className="bill-status pending">رسید در صف بررسی</span>}
    </div>
  );
}
export function MembershipSummary({
  studentId,
  csrfToken,
  archived,
}: {
  studentId: string;
  csrfToken: string;
  archived: boolean;
}) {
  const r = resource(
    panelApi.useMembershipQuery(studentId, {
      pollingInterval: 30000,
      skipPollingIfUnfocused: true,
      refetchOnFocus: true,
    }),
  );
  if (!r.data) return <LoadState shape="form" error={r.error} reload={r.reload} />;
  return (
    <section className="card term-summary">
      <MembershipStatus info={r.data} />
      <Link
        className="text-link"
        href={studentId === 'me' ? '/student/payments' : '/coach/payments'}
      >
        {studentId === 'me' ? 'تمدید و سوابق پرداخت' : 'مدیریت پرداخت‌ها'} <ArrowLeft size={16} />
      </Link>
      <FreezePanel
        info={r.data}
        studentId={studentId}
        csrfToken={csrfToken}
        archived={archived}
        reload={r.reload}
      />
    </section>
  );
}
