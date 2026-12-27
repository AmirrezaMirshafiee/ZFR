import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSmsAdapter } from '../src/modules/notifications/sms';
import { loadConfig } from '../src/core/config';
const config = () =>
  loadConfig({
    MONGODB_URI: 'mongodb://127.0.0.1/test',
    SMS_PROVIDER: 'limo',
    SMS_KEY: 'test-key',
  });
afterEach(() => vi.unstubAllGlobals());
describe('Limo API contract', () => {
  it('uses the official POST endpoints and keeps the key in server headers', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ success: true }), { status: 200 }));
    vi.stubGlobal('fetch', fetcher);
    const sms = createSmsAdapter(config());
    await sms.requestCode!('09123456789');
    const [url, options] = fetcher.mock.calls[0]!;
    expect(url).toBe('https://api.limosms.com/api/sendcode');
    expect(options.headers.ApiKey).toBe('test-key');
    expect(JSON.parse(options.body)).toEqual({ Mobile: '09123456789', Footer: 'تیم ظفر' });
    fetcher.mockResolvedValue(new Response(JSON.stringify({ success: false }), { status: 200 }));
    expect(await sms.verifyCode!('09123456789', '12345')).toBe(false);
    expect(fetcher.mock.calls[1]![0]).toContain('/CheckCode');
  });
  it('fails closed on malformed replies and server failures', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"success":"true"}')));
    await expect(createSmsAdapter(config()).verifyCode!('09123456789', '12345')).rejects.toThrow(
      'SMS_INVALID_RESPONSE',
    );
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 503 })));
    await expect(createSmsAdapter(config()).requestCode!('09123456789')).rejects.toThrow(
      'SMS_DELIVERY_UNCONFIRMED',
    );
  });
  it('requires an explicit sender or pattern for notifications, with no unsafe retry', async () => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    const sms = createSmsAdapter(config()),
      message = {
        mobile: '09123456789',
        template: 'program-published',
        parameters: { name: 'شاگرد' },
        idempotencyKey: 'test',
      };
    expect(sms.retrySafe).toBe(false);
    await expect(sms.send(message)).rejects.toThrow('SMS_TEMPLATE_REQUIRED');
    expect(fetcher).not.toHaveBeenCalled();
    fetcher.mockResolvedValue(new Response('{"success":true}'));
    await createSmsAdapter({ ...config(), SMS_SENDER: '300000' }).send(message);
    expect(JSON.parse(fetcher.mock.calls[0]![1].body).MobileNumber).toEqual(['09123456789']);
    fetcher.mockResolvedValue(new Response('{"success":true}'));
    await createSmsAdapter({ ...config(), SMS_PROGRAM_PATTERN: '42' }).send(message);
    expect(JSON.parse(fetcher.mock.calls[1]![1].body)).toEqual({
      OtpId: 42,
      ReplaceToken: ['شاگرد'],
      MobileNumber: '09123456789',
      Send: true,
    });
  });
});
