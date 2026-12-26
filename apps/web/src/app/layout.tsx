import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import { Providers } from '@/components/providers';
import './globals.css';
const estedad = localFont({
  src: '../../public/fonts/estedad.ttf',
  variable: '--font-estedad',
  display: 'swap',
  weight: '100 900',
});
export const metadata: Metadata = {
  title: { default: 'تیم ظفر | همراه مسیر تمرین شما', template: '%s | تیم ظفر' },
  description: 'تیم ظفر؛ پنل اختصاصی ارسلان ظفر و شاگردان ورزشی',
  appleWebApp: { capable: true, title: 'تیم ظفر', statusBarStyle: 'default' },
};
export const viewport: Viewport = { themeColor: '#0d1217', width: 'device-width', initialScale: 1 };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="fa" dir="rtl" className={estedad.variable}>
      <body>
        <noscript>
          <p className="form-error">برای ورود به حساب، JavaScript مرورگر را فعال کنید.</p>
        </noscript>
        <a className="skip-link" href="#main">
          رفتن به محتوا
        </a>
        {children}
        <Providers />
      </body>
    </html>
  );
}
