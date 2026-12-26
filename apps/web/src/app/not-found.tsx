import Link from 'next/link';
import { Button } from '@/components/ui/button';
export default function NotFound() {
  return (
    <main id="main" className="standalone-state">
      <div className="error-number" dir="ltr">
        4<span>0</span>4
      </div>
      <h1>این مسیر به باشگاه نمی‌رسد</h1>
      <p className="muted">صفحه موردنظر پیدا نشد یا جابه‌جا شده است.</p>
      <Button asChild variant="accent">
        <Link href="/">بازگشت به خانه</Link>
      </Button>
    </main>
  );
}
