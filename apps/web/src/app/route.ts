import type { NextRequest } from 'next/server';
import { readTheme, themeCookie } from '@/lib/theme';
import { getImageProps } from 'next/image';
import { siteUrl, siteDescription } from '@/lib/site';

// The public page uses native links and disclosure elements. Keep the panel's
// React runtime, session requests and service worker off the public entry path.
const escapeAttribute = (value: string) =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
const { props: logo } = getImageProps({
  src: '/images/logo-black.png',
  width: 90,
  height: 60,
  alt: 'لوگوی تیم ظفر',
});
const title = 'تیم ظفر | برنامه تمرینی و کراس‌فیت با ارسلان ظفر';
const homeFont = '/fonts/estedad-home.woff2';
export function GET(request: NextRequest) {
  const theme = readTheme(request.cookies.get(themeCookie)?.value);
  const dark = theme === 'dark';
  const themeLabel = dark ? 'فعال کردن تم روشن' : 'فعال کردن تم تیره';
  const icon = dark
    ? '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/>'
    : '<path d="M20.9 13A9 9 0 0 1 11 3.1a9 9 0 1 0 9.9 9.9Z"/>';
  const nonce = escapeAttribute(request.headers.get('x-nonce') ?? '');
  const origin = escapeAttribute(siteUrl);
  const description = escapeAttribute(siteDescription);
  const schema = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': `${siteUrl}/#team`,
        name: 'تیم ظفر',
        url: siteUrl,
        logo: `${siteUrl}/images/logo-black.png`,
        employee: { '@type': 'Person', name: 'ارسلان ظفر', jobTitle: 'مربی' },
      },
      {
        '@type': 'WebSite',
        url: siteUrl,
        name: 'تیم ظفر',
        inLanguage: 'fa-IR',
        publisher: { '@id': `${siteUrl}/#team` },
      },
    ],
  };

  const html = `<!doctype html>
<html lang="fa" dir="rtl" data-theme="${theme}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#0d1217">
  <title>${title}</title>
  <meta name="description" content="${description}">
  <meta name="robots" content="index, follow">
  <link rel="canonical" href="${origin}/">
  <link rel="icon" href="/icon.svg" type="image/svg+xml">
  <link rel="manifest" href="/manifest.webmanifest">
  <link rel="preload" href="${homeFont}" as="font" type="font/woff2" crossorigin fetchpriority="high">
  <link rel="stylesheet" href="/home.css">
  <meta property="og:type" content="website">
  <meta property="og:url" content="${origin}/">
  <meta property="og:locale" content="fa_IR">
  <meta property="og:site_name" content="تیم ظفر">
  <meta property="og:title" content="${title}">
  <meta property="og:description" content="${description}">
  <meta property="og:image" content="${origin}/images/back.jpg">
  <meta property="og:image:alt" content="ورزشکار در حال تمرین عضلات پشت">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${title}">
  <meta name="twitter:description" content="${description}">
  <meta name="twitter:image" content="${origin}/images/back.jpg">
  <script type="application/ld+json" nonce="${nonce}">${JSON.stringify(schema).replace(/</g, '\\u003c')}</script>
</head>
<body>
  <a class="skip-link" href="#main">رفتن به محتوا</a>
    <div class="public-site">
      <header class="public-header">
        <a href="/" aria-label="تیم ظفر، صفحه اصلی">
          <img src="${escapeAttribute(logo.src)}" srcset="${escapeAttribute(logo.srcSet!)}" alt="لوگوی تیم ظفر" width="90" height="60">
        </a>
        <nav aria-label="منوی سایت">
          <a href="#training">شیوه تمرین</a>
          <a href="#questions">پرسش‌ها</a>
          <a href="/login">ورود به پنل</a>
          <form method="post" action="/theme?mode=${dark ? 'light' : 'dark'}">
            <button type="submit" class="theme-toggle" aria-label="${themeLabel}" title="${themeLabel}">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icon}</svg>
            </button>
          </form>
        </nav>
      </header>
      <main id="main">
        <section class="public-hero">
          <div class="public-hero-copy">
            <span class="eyebrow">تیم ظفر · ارسلان ظفر</span>
            <h1>
              هر جلسه،
              <br />
              یک قدم <em>قوی‌تر.</em>
            </h1>
            <p>
              برنامه تمرینی‌ات را منظم دنبال کن؛ از تمرین قدرتی تا WOD کراس‌فیت، همراه با تقویم
              جلسات و نسخه‌های برنامه در پنل شخصی تو.
            </p>
            <a class="button button-accent" href="/login">
                ورود به برنامه من <span aria-hidden="true">↖</span>
              </a>

            <small>ورود ویژه شاگردانی که مربی حسابشان را ثبت کرده است.</small>
          </div>
          <div class="public-hero-photo">
            <img src="/images/back.jpg" alt="ورزشکار در حال تمرین عضلات پشت" fetchpriority="high">
            <span>هر روز، یک قدم جلوتر</span>
          </div>
        </section>
        <section id="training" class="public-section">
          <span class="eyebrow">تمرکز روی مسیر تو</span>
          <h2>برنامه‌ای خوانا، برای هر سبک تمرین</h2>
          <p class="public-lead">
            مربی جزئیات جلسه را مشخص می‌کند و تو برنامه منتشرشده را در یک جای مشخص می‌بینی.
          </p>
          <div class="public-features">
            <article><span class="icon-tile" aria-hidden="true">۰۱</span>
              <h3>تمرین قدرتی</h3><p>حرکت‌ها، ست، تکرار، وزنه و زمان استراحت کنار هم، با توضیحی که مربی برای هر تمرین ثبت می‌کند.</p></article>
            <article><span class="icon-tile" aria-hidden="true">۰۲</span>
              <h3>WOD کراس‌فیت</h3><p>جلسه‌های AMRAP، EMOM و TABATA یا ترکیبی از چند بخش، با زمان‌بندی و راندهای مشخص.</p></article>
            <article><span class="icon-tile" aria-hidden="true">۰۳</span>
              <h3>تقویم شمسی</h3><p>تاریخ جلسات و بازه برنامه با تقویم شمسی، برای دیدن زمان هر تمرین روی موبایل و دسکتاپ.</p></article>
            <article><span class="icon-tile" aria-hidden="true">۰۴</span>
              <h3>نسخه‌ها و PDF</h3><p>هر برنامه منتشرشده نسخه مستقلی دارد. برنامه‌های دارای دسترسی را در پنل ببین و PDF آن‌ها را دریافت کن.</p></article>
          </div>
        </section>
        <section class="public-coach">
          <div>
            <span class="eyebrow">همراه مسیر تمرین</span>
            <h2>تیم ظفر، با ارسلان ظفر</h2>
            <p>
              برنامه‌ریزی مربی و دسترسی خصوصی شاگرد در یک فضای مشترک. جزئیات جلسه، نسخه‌های تمرین و
              تقویم، برای پیگیری منظم برنامه کنار هم قرار گرفته‌اند.
            </p>
          </div>
          <a href="/login/otp" class="public-text-link">
            ورود با کد پیامکی <span aria-hidden="true">↖</span>
          </a>
        </section>
        <section class="public-section public-faq" id="questions">
          <h2>پرسش‌های متداول</h2>
          <details>
            <summary>چطور وارد پنل تمرین شوم؟</summary>
            <p>
              با شماره‌ای که مربی برای حساب شما ثبت کرده، از صفحه ورود استفاده کنید. ورود با رمز
              عبور یا کد پیامکی در دسترس است.
            </p>
          </details>
          <details>
            <summary>برنامه تمرین چه زمانی نمایش داده می‌شود؟</summary>
            <p>پس از انتشار مربی و ثبت دسترسی دوره، نسخه برنامه در پنل شما نمایش داده می‌شود.</p>
          </details>
          <details>
            <summary>آیا برنامه‌های قبلی باقی می‌مانند؟</summary>
            <p>
              نسخه‌هایی که دسترسی آن‌ها برای شما ثبت شده، در آرشیو برنامه‌های پنل باقی می‌مانند.
              نسخه جدید جای PDF قبلی را نمی‌گیرد.
            </p>
          </details>
        </section>
      </main>
      <footer class="public-footer">
        <span>تیم ظفر · هر روز، یک قدم قوی‌تر</span>
        <a href="/login">ورود به پنل</a>
      </footer>
    </div>
</body>
</html>`;
  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'private, no-store',
      Link: `<${homeFont}>; rel=preload; as=font; type="font/woff2"; crossorigin; fetchpriority=high`,
    },
  });
}
