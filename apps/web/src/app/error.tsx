'use client';
import { Button } from '@/components/ui/button';
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main id="main" className="standalone-state">
      <span className="eyebrow">یک توقف کوتاه</span>
      <h1>ارتباط با باشگاه برقرار نشد</h1>
      <p className="muted">چند لحظه دیگر دوباره تلاش کنید.</p>
      <Button onClick={reset} variant="accent">
        تلاش دوباره
      </Button>
    </main>
  );
}
