'use client';
import { LinkProgress, QueryProgress } from './ui/pending';
import { NotificationSettings } from './student/notification-settings';
import { useCommand } from '@/store/commands';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { useAppDispatch } from '@/store';
import { panelApi } from '@/store/data';
import { useEffect, useState, type ReactNode } from 'react';
import {
  LayoutDashboard,
  Users,
  Dumbbell,
  Layers3,
  CalendarDays,
  CreditCard,
  ChartNoAxesCombined,
  Bell,
  Settings2,
  LogOut,
  Menu,
  House,
  UserRound,
  ShieldCheck,
  ArrowUpLeft,
} from 'lucide-react';
import type { AuthResponse } from '@zfr/shared';
import { toast } from 'sonner';
import { ThemeToggle } from './ui/theme-toggle';
import { Button } from './ui/button';
import { Dialog } from './ui/dialog';
const coachLinks = [
  { title: 'خانه', icon: LayoutDashboard, href: '/coach' },
  { title: 'شاگردان', icon: Users, href: '/coach/students' },
  { title: 'بانک حرکات', icon: Dumbbell, href: '/coach/exercises' },
  { title: 'برنامه‌ها', icon: Layers3, href: '/coach/programs' },
  { title: 'تقویم', icon: CalendarDays, href: '/coach/calendar' },
  { title: 'پرداخت‌ها', href: '/coach/payments', icon: CreditCard },
  { title: 'گزارش‌ها', href: '/coach/reports', icon: ChartNoAxesCombined },
  { title: 'اعلان‌ها', icon: Bell, href: '/coach/notifications' },
  { title: 'تنظیمات', href: '/coach/settings', icon: Settings2 },
  { title: 'حساب من', icon: UserRound, href: '/coach/account' },
];
const studentLinks = [
  { title: 'خانه', icon: House, href: '/student' },
  { title: 'برنامه', icon: Dumbbell, href: '/student/programs' },
  { title: 'اعلان‌ها', icon: Bell, href: '/student/notifications' },
  { title: 'پرداخت', href: '/student/payments', icon: CreditCard },
  { title: 'من', icon: UserRound, href: '/student/account' },
];
export function PanelShell({
  session,
  children,
  date,
}: {
  session: AuthResponse;
  children: ReactNode;
  date: string;
}) {
  const student = session.user.role === 'student',
    links = student
      ? studentLinks
      : coachLinks.filter(
          (link) =>
            session.user.role === 'coach' || ['/coach', '/coach/account'].includes(link.href || ''),
        );
  const pathname = usePathname();
  const { busy, logout } = useLogout(session.csrfToken);
  const nav = (
    <nav className="side-nav" aria-label="منوی اصلی">
      {links.map(({ title, href, icon: Icon }) =>
        href ? (
          <Link
            key={title}
            href={href}
            className={
              pathname === href || (href !== '/coach' && pathname.startsWith(`${href}/`))
                ? 'selected'
                : ''
            }
            aria-current={pathname === href ? 'page' : undefined}
          >
            <Icon size={20} />
            {title}
            <LinkProgress />
            {pathname === href && <span className="nav-dot" />}
          </Link>
        ) : (
          <span className="unavailable-nav" key={title} aria-disabled="true">
            <Icon size={20} />
            {title}
            <small>به‌زودی</small>
          </span>
        ),
      )}
    </nav>
  );
  return (
    <div className={`panel-app ${student ? 'student-app' : ''}`}>
      {!student && (
        <aside className="sidebar">
          <Link href="/coach" className="sidebar-brand">
            <Image src="/icon.svg" alt="تیم ظفر" width={52} height={52} className="brand-logo" />
            <span>پنل مربی</span>
          </Link>
          <div className="sidebar-divider" />
          {nav}
          <div className="sidebar-bottom">
            <span className="avatar">{session.user.name.slice(0, 1)}</span>
            <div>
              <b>{session.user.name}</b>
              <small>{session.user.role === 'assistant' ? 'دستیار' : 'مربی'}</small>
            </div>
            <Button
              variant="ghost"
              size="icon"
              aria-label="خروج از حساب"
              onClick={logout}
              loading={busy}
            >
              {!busy && <LogOut size={20} />}
            </Button>
          </div>
        </aside>
      )}
      <div className="panel-main">
        <QueryProgress />
        <header className="topbar">
          <div className="topbar-heading">
            {!student && (
              <div className="mobile-only">
                <Dialog
                  key={pathname}
                  trigger={
                    <Button variant="secondary" size="icon" aria-label="باز کردن منو">
                      <Menu />
                    </Button>
                  }
                  title="پنل مربی"
                  description="مسیر دلخواه را انتخاب کنید."
                >
                  {nav}
                </Dialog>
              </div>
            )}
            {student ? (
              <Image src="/icon.svg" alt="تیم ظفر" width={44} height={44} className="brand-logo" />
            ) : (
              <>
                <Image
                  src="/icon.svg"
                  alt="تیم ظفر"
                  width={38}
                  height={38}
                  className="brand-logo mobile-only"
                />
                <span className="muted">تیم ظفر · ارسلان ظفر</span>
              </>
            )}
          </div>
          <div className="topbar-actions">
            <time>{date}</time>
            {session.user.role !== 'assistant' && (
              <LiveBell key={session.user.id} student={student} />
            )}
            <ThemeToggle />
            <Link
              href={student ? '/student/account' : '/coach/account'}
              className="avatar"
              aria-label="حساب من"
            >
              {session.user.name.slice(0, 1)}
            </Link>
          </div>
        </header>
        <main id="main" className="panel-content">
          {children}
        </main>
        <footer className="panel-footer">
          <span>هر روز، یک قدم قوی‌تر</span>
          <span>تیم ظفر</span>
        </footer>
      </div>
      {student && (
        <nav className="bottom-nav" aria-label="منوی شاگرد">
          {studentLinks.map(({ title, icon: Icon, href }) =>
            href ? (
              <Link
                href={href}
                key={title}
                aria-current={pathname === href ? 'page' : undefined}
                className={
                  pathname === href || (href !== '/student' && pathname.startsWith(href + '/'))
                    ? 'selected'
                    : ''
                }
              >
                <Icon size={22} />
                {title}
                <LinkProgress />
              </Link>
            ) : (
              <span key={title} aria-disabled="true" title="به‌زودی">
                <Icon size={22} />
                {title}
              </span>
            ),
          )}
        </nav>
      )}
    </div>
  );
}
function useLogout(csrfToken: string) {
  const api = useCommand();
  const [busy, setBusy] = useState(false);
  async function logout() {
    setBusy(true);
    try {
      await api('/auth/logout', { method: 'POST', csrfToken });
      // Drop the Next router cache and local state along with the Redux session.
      window.location.replace('/login');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'خروج انجام نشد. دوباره تلاش کنید.');
      setBusy(false);
    }
  }
  return { busy, logout };
}
export function AccountCard({ session }: { session: AuthResponse }) {
  const { busy, logout } = useLogout(session.csrfToken);
  return (
    <>
      <div className="account-grid">
        <section className="card account-profile">
          <span className="avatar avatar-large">{session.user.name.slice(0, 1)}</span>
          <h2>{session.user.name}</h2>
          <p dir="ltr" className="muted">
            {session.user.mobile}
          </p>
          <span className="badge blue">
            {session.user.role === 'student'
              ? 'شاگرد'
              : session.user.role === 'coach'
                ? 'مربی'
                : 'دستیار'}
          </span>
        </section>
        <section className="card">
          <span className="icon-tile">
            <ShieldCheck />
          </span>
          <h2>امنیت حساب</h2>
          <p className="muted">
            رمز حساب خود را به‌روز نگه دارید. با تغییر رمز، نشست‌های قبلی بسته می‌شوند.
          </p>
          <Button asChild variant="secondary">
            <Link href="/change-password">
              تغییر رمز عبور
              <ArrowUpLeft size={18} />
            </Link>
          </Button>
          <div className="account-logout">
            <p>از یک دستگاه مشترک استفاده می‌کنید؟</p>
            <Button variant="danger" onClick={logout} loading={busy}>
              <LogOut size={18} />
              {busy ? 'در حال خروج…' : 'خروج از حساب'}
            </Button>
          </div>
        </section>
      </div>
      {session.user.role !== 'assistant' && (
        <NotificationSettings
          csrfToken={session.csrfToken}
          student={session.user.role === 'student'}
        />
      )}
    </>
  );
}

function LiveBell({ student }: { student: boolean }) {
  const dispatch = useAppDispatch();
  const [waiting, setWaiting] = useState(true);
  const unread = panelApi.useUnreadQuery(undefined, { pollingInterval: waiting ? 30000 : 0 });
  useEffect(() => {
    if (!window.EventSource) return;
    const stream = new EventSource('/api/v1/notifications/stream');
    let previous = '';
    stream.onmessage = (event) => {
      setWaiting(false);
      if (previous !== event.data)
        dispatch(
          panelApi.util.invalidateTags([
            'Notifications',
            ...(student
              ? (['MyPrograms', 'Membership', 'Payments'] as const)
              : (['Payments', 'Programs'] as const)),
          ]),
        );
      previous = event.data;
    };
    stream.onerror = () => {
      previous = '';
      setWaiting(true);
    };
    stream.addEventListener('expired', () => {
      stream.close();
      window.dispatchEvent(new Event('zfr:expired'));
    });
    return () => stream.close();
  }, [student, dispatch]);
  const count = unread.data?.count ?? 0;
  return (
    <Link
      className="live-bell"
      href={student ? '/student/notifications' : '/coach/notifications'}
      aria-label={'پیام‌های خوانده‌نشده، ' + count.toLocaleString('fa-IR')}
    >
      <Bell size={20} />
      {unread.isLoading && <span className="loading-dot shimmer" />}
      {count > 0 && <b aria-live="polite">{count > 99 ? '۹۹+' : count.toLocaleString('fa-IR')}</b>}
    </Link>
  );
}
