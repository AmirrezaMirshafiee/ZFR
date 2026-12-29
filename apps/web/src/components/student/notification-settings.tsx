'use client';
import { useState } from 'react';
import { BellRing, Smartphone } from 'lucide-react';
import { toast } from 'sonner';
import { useCommand } from '@/store/commands';
import { panelApi, resource } from '@/store/data';
import { Button } from '../ui/button';
import { LoadState, messageOf } from '../training/common';

function vapidKey(key: string) {
  const bytes = atob(
    key
      .replace(/-/g, '+')
      .replace(/_/g, '/')
      .padEnd(Math.ceil(key.length / 4) * 4, '='),
  );
  return Uint8Array.from(bytes, (c) => c.charCodeAt(0));
}
export function NotificationSettings({
  csrfToken,
  student,
}: {
  csrfToken: string;
  student: boolean;
}) {
  const r = resource(panelApi.useNotificationPreferencesQuery());
  const [busy, setBusy] = useState('');
  const command = useCommand();
  const prefs = r.data;
  if (!prefs) return <LoadState shape="form" error={r.error} reload={r.reload} />;
  async function change(action: 'sms' | 'device' | 'push') {
    if (!prefs || busy) return;
    setBusy(action);
    try {
      if (action === 'device') {
        if (prefs.subscribed) {
          await command('/push/subscriptions', { method: 'DELETE', csrfToken });
          if ('serviceWorker' in navigator) {
            const reg = await navigator.serviceWorker.getRegistration();
            await (await reg?.pushManager?.getSubscription())?.unsubscribe().catch(() => {});
          }
        } else {
          if (
            !prefs.publicKey ||
            !('Notification' in window) ||
            !('serviceWorker' in navigator) ||
            !('PushManager' in window) ||
            !window.isSecureContext
          )
            throw new Error('این مرورگر از اعلان پشتیبانی نمی‌کند. راهنمای نصب را ببینید.');
          if ((await Notification.requestPermission()) !== 'granted')
            throw new Error('برای فعال‌سازی، اجازه اعلان را در تنظیمات مرورگر بدهید.');
          const registration = await navigator.serviceWorker.getRegistration();
          if (!registration?.active)
            throw new Error('سرویس اعلان آماده نیست. صفحه را تازه‌سازی کنید.');
          const manager = registration.pushManager;
          const device =
            (await manager.getSubscription()) ??
            (await manager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: vapidKey(prefs.publicKey),
            }));
          await command('/push/subscriptions', {
            method: 'POST',
            csrfToken,
            body: { endpoint: device.endpoint, keys: device.toJSON().keys },
          });
        }
      } else {
        await command('/me/notification-preferences', {
          method: 'PUT',
          csrfToken,
          body: { push: prefs.push, sms: prefs.sms, [action]: !prefs[action] },
        });
      }
      toast.success('تنظیمات اعلان ذخیره شد.');
    } catch (e) {
      toast.error(messageOf(e));
    } finally {
      setBusy('');
    }
  }
  const toggle = (
    action: 'device' | 'sms' | 'push',
    label: string,
    enabled: boolean,
    disabled = false,
  ) => (
    <div className="portal-between" key={action}>
      <span>{label}</span>
      <Button
        role="switch"
        aria-label={label}
        aria-checked={enabled}
        size="small"
        variant={enabled ? 'accent' : 'secondary'}
        disabled={disabled || !!busy || r.loading}
        loading={busy === action}
        onClick={() => change(action)}
      >
        {enabled ? 'روشن' : 'خاموش'}
      </Button>
    </div>
  );
  return (
    <section className="card push-settings">
      <h2>
        <BellRing size={21} /> تنظیمات اعلان
      </h2>
      <p className="muted">
        اعلان‌های داخل پنل همیشه فعال‌اند. با خروج از حساب، اشتراک این دستگاه حذف می‌شود.
      </p>
      {toggle(
        'device',
        'اعلان روی این دستگاه',
        prefs.subscribed,
        !prefs.publicKey && !prefs.subscribed,
      )}
      {!prefs.publicKey && (
        <p className="muted">سرویس اعلان مرورگر هنوز روی سرور تنظیم نشده است.</p>
      )}
      {(prefs.push || prefs.subscribed) &&
        toggle('push', 'ارسال پوش به دستگاه‌های عضو', prefs.push)}
      {student && toggle('sms', 'پیامک برنامه، پرداخت و تمدید', prefs.sms)}
      <details>
        <summary>
          <Smartphone size={17} /> راهنمای نصب و دریافت اعلان
        </summary>
        <p>
          در اندروید از منوی مرورگر «نصب برنامه» را بزنید. در آیفون یا آیپد از منوی اشتراک‌گذاری
          Safari گزینه Add to Home Screen را انتخاب کنید و برنامه را از صفحه اصلی باز کنید.
        </p>
        <p>
          گزینه اعلان روی این دستگاه را روشن کنید و مجوز مرورگر را بپذیرید. اگر قبلاً درخواست را رد
          کرده‌اید، دسترسی اعلان را در تنظیمات سایت فعال کنید.
        </p>
      </details>
    </section>
  );
}
