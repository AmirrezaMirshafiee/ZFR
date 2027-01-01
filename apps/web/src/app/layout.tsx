import { cookies } from 'next/headers';
import { themeCookie, readTheme } from '@/lib/theme';
import { connection } from 'next/server';
import { siteUrl, siteDescription } from '@/lib/site';
import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import { Providers } from '@/components/providers';
import '@daypicker/react/style.css';
import './globals.css';
import './controls.css';
import './billing.css';
import './portal.css';
import './execution.css';
import './management.css';
import './feedback.css';
import './progress.css';
import './choices.css';
import './freeze.css';
const estedad = localFont({
  src: '../../public/fonts/estedad.woff2',
  variable: '--font-estedad',
  display: 'swap',
  weight: '100 900',
});
export const metadata: Metadata = {
  title: { default: 'تیم ظفر | همراه مسیر تمرین شما', template: '%s | تیم ظفر' },
  metadataBase: new URL(siteUrl),
  description: siteDescription,
  robots: { index: false, follow: false },
  openGraph: {
    type: 'website',
    locale: 'fa_IR',
    siteName: 'تیم ظفر',
    title: 'تیم ظفر | برنامه تمرینی با ارسلان ظفر',
    description: siteDescription,
    images: [{ url: '/images/back.jpg', alt: 'تیم ظفر؛ همراه مسیر تمرین' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'تیم ظفر',
    description: siteDescription,
    images: ['/images/back.jpg'],
  },
  appleWebApp: { capable: true, title: 'تیم ظفر', statusBarStyle: 'default' },
};
export const viewport: Viewport = { themeColor: '#0d1217', width: 'device-width', initialScale: 1 };
export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  await connection();
  const theme = readTheme((await cookies()).get(themeCookie)?.value);
  return (
    <html data-theme={theme} lang="fa" dir="rtl" className={estedad.variable}>
      <body>
        <noscript>
          <p className="form-error">برای ورود به حساب، JavaScript مرورگر را فعال کنید.</p>
        </noscript>
        <a className="skip-link" href="#main">
          رفتن به محتوا
        </a>
        <Providers theme={theme}>{children}</Providers>
      </body>
    </html>
  );
}
