import Image from 'next/image';
import type { ReactNode } from 'react';
export function AuthCard({
  eyebrow,
  title,
  description,
  children,
  dark = false,
}: {
  eyebrow: string;
  title: string;
  description: string;
  children: ReactNode;
  dark?: boolean;
}) {
  return (
    <main className={`auth-page ${dark ? 'dark-auth' : ''}`} id="main">
      <section className="auth-visual" aria-label="تیم ظفر، همراه مسیر قوی‌تر شدن">
        <Image
          src="/images/back.jpg"
          alt="ورزشکار در حال تمرین عضلات پشت"
          fill
          priority
          sizes="(max-width: 760px) 100vw, 55vw"
          className="auth-photo"
        />
        <div className="auth-shade" />
        <div className="visual-brand">
          <Image
            src="/images/logo-white.png"
            alt="تیم ظفر"
            width={108}
            height={72}
            className="brand-logo"
          />
          <span>هر روز، یک قدم قوی‌تر.</span>
        </div>
        <div className="visual-copy">
          <span className="eyebrow">تیم ظفر · ارسلان ظفر</span>
          <h2>
            قوی‌تر شدن،
            <br />
            <em>از اینجا شروع می‌شود.</em>
          </h2>
          <p>
            برنامه، تمرین و مسیر پیشرفت شما.
            <br />
            همه در یک فضای اختصاصی.
          </p>
          <div className="visual-line">
            <span />
            <span />
            <span className="active" />
          </div>
        </div>
      </section>
      <section className="auth-content">
        <div className="auth-top">
          <Image
            src={dark ? '/images/logo-white.png' : '/images/logo-black.png'}
            width={72}
            height={48}
            alt="تیم ظفر"
            className="brand-logo"
          />
          <span>تیم ظفر</span>
        </div>
        <div className="auth-inner">
          <span className="eyebrow">{eyebrow}</span>
          <h1>{title}</h1>
          <p className="auth-description">{description}</p>
          {children}
        </div>
        <footer className="auth-footer">
          <span>همراه مسیر تمرین شما</span>
          <span>
            تیم ظفر ©{' '}
            {new Intl.DateTimeFormat('fa-IR', { year: 'numeric', timeZone: 'Asia/Tehran' }).format(
              new Date(),
            )}
          </span>
        </footer>
      </section>
    </main>
  );
}
