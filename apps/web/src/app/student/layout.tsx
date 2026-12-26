import { requireSession } from '@/lib/auth';
import { PanelShell } from '@/components/panel-shell';
import { formatPersianDate, tehranDate } from '@zfr/shared';
export default async function Layout({ children }: { children: React.ReactNode }) {
  const session = await requireSession('student');
  return (
    <PanelShell session={session} date={formatPersianDate(tehranDate())}>
      {children}
    </PanelShell>
  );
}
