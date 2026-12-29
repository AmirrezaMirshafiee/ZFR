import { requireCoach } from '@/lib/auth';
import { reportKinds, reportFilters, tehranDate } from '@zfr/shared';
import { Reports } from '@/components/management/reports';
export const metadata = { title: 'گزارش‌ها' };
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireCoach();
  const params = await searchParams;
  const kind = reportKinds.find((k) => k === params.kind) ?? 'income';
  const filter =
    typeof params.filter === 'string' && Object.hasOwn(reportFilters[kind], params.filter)
      ? params.filter
      : 'all';
  const daily = params.period === 'today' && kind === 'income';
  return (
    <Reports
      kind={kind}
      filter={filter}
      daily={daily}
      today={tehranDate()}
      key={kind + filter + daily}
    />
  );
}
