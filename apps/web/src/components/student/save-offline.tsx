'use client';
import { useSyncExternalStore, useState } from 'react';
import { WifiOff } from 'lucide-react';
import { toast } from 'sonner';
import type { ProgramVersion } from '@zfr/shared';
import { clearWorkout, saveWorkout, watchWorkout, storedVersion } from '@/lib/offline';
import { Button } from '../ui/button';

export function SaveOffline({ version }: { version: ProgramVersion }) {
  const [busy, setBusy] = useState(false);
  const saved = useSyncExternalStore(watchWorkout, storedVersion, () => '') === version.id;
  return (
    <section className="card save-workout">
      <div>
        <h3>
          <WifiOff size={18} /> تمرین بدون اینترنت
        </h3>
        <p className="muted">
          {saved
            ? 'نسخه متنی ذخیره شد. در زمان قطع اینترنت صفحه را دوباره باز کنید.'
            : 'فقط روی دستگاه شخصی ذخیره کنید. متن برنامه تا ۷ روز و حداکثر تا پایان نشست یا برنامه می‌ماند و با خروج پاک می‌شود.'}
        </p>
      </div>
      <Button
        variant="secondary"
        loading={busy}
        onClick={async () => {
          if (saved) {
            clearWorkout();
            return;
          }
          setBusy(true);
          try {
            await saveWorkout(version);
            toast.success('برنامه برای تمرین آفلاین ذخیره شد.');
          } catch (e) {
            toast.error(e instanceof Error ? e.message : 'ذخیره انجام نشد.');
          } finally {
            setBusy(false);
          }
        }}
      >
        {saved ? 'حذف نسخه آفلاین' : 'ذخیره آفلاین'}
      </Button>
    </section>
  );
}
