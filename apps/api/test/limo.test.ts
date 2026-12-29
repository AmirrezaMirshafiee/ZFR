import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSmsAdapter, smsInfo } from '../src/modules/notifications/sms';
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
  it('uses separate billing patterns and never sends the program template for a payment', async () => {
    const fetcher = vi.fn().mockImplementation(async () => new Response('{"success":true}'));
    vi.stubGlobal('fetch', fetcher);
    const send = {
      mobile: '09123456789',
      template: 'payment-approved',
      parameters: { name: 'شاگرد' },
      idempotencyKey: 'test',
    };
    const base = { ...config(), SMS_PROGRAM_PATTERN: '13' };
    await expect(createSmsAdapter(base).send(send)).rejects.toThrow('SMS_TEMPLATE_REQUIRED');
    expect(fetcher).not.toHaveBeenCalled();
    const adapter = createSmsAdapter({
      ...base,
      SMS_PAYMENT_APPROVED_PATTERN: '31',
      SMS_PAYMENT_REJECTED_PATTERN: '32',
      SMS_PAYMENT_PARTIAL_PATTERN: '33',
      SMS_RENEWAL_PATTERN: '34',
    });
    for (const template of [
      'payment-approved',
      'payment-rejected',
      'payment-partial',
      'membership-reminder',
    ])
      await adapter.send({ ...send, template });
    expect(fetcher.mock.calls.map((call) => JSON.parse(call[1].body).OtpId)).toEqual([
      31, 32, 33, 34,
    ]);
  });
});

it('reads only Limo credit and pattern metadata, with no redirects or personal data in the result', async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        success: true,
        result: {
          credit: '15000',
          smsCount: 7,
          userSmsPrice: { userId: 'hidden', op_1000: 2000, op_2000: 0, op_unknown: 3000 },
          firstName: 'hidden',
        },
      }),
    )
    .mockResolvedValueOnce(Response.json({ success: true, data: [] }));
  vi.stubGlobal('fetch', fetcher);
  const result = await smsInfo(config());
  expect(result).toEqual({
    connected: true,
    credit: 15000,
    smsCount: 7,
    rates: [{ operator: '1000', rial: 2000 }],
    patternCount: 0,
    configured: [],
    sender: false,
  });
  expect(fetcher.mock.calls.map(([url]) => url.split('/').pop())).toEqual([
    'getcurrentcredit',
    'GetPatterns',
  ]);
  expect(
    fetcher.mock.calls.every(
      ([, options]) => options.redirect === 'error' && options.body === '{}',
    ),
  ).toBe(true);
});
it('does not claim a working connection on malformed account data', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ success: true, result: { credit: null }, data: [] })),
  );
  await expect(smsInfo(config())).rejects.toThrow();
});

it('picks the current team line on each send, keeps the environment fallback and prefers patterns', async () => {
  const fetcher = vi.fn().mockImplementation(async () => Response.json({ success: true }));
  vi.stubGlobal('fetch', fetcher);
  const sender = vi
    .fn()
    .mockResolvedValueOnce('30001234')
    .mockResolvedValueOnce('')
    .mockResolvedValueOnce('50001234');
  const sms = createSmsAdapter(
    { ...config(), SMS_SENDER: '10001234', SMS_PAYMENT_APPROVED_PATTERN: '55' },
    sender,
  );
  const base = { mobile: '09123456789', parameters: { name: 'شاگرد' }, idempotencyKey: 'test' };
  for (const template of [
    'program-published',
    'payment-approved',
    'membership-reminder',
    'payment-rejected',
  ])
    await sms.send({ ...base, template });
  expect(sender).toHaveBeenCalledTimes(3);
  const payloads = fetcher.mock.calls.map(([, options]) => JSON.parse(options.body));
  expect(payloads.map((p) => p.SenderNumber ?? p.OtpId)).toEqual([
    '30001234',
    55,
    '10001234',
    '50001234',
  ]);
  expect(payloads[0].Message).toContain('تیم ظفر');
});

it('reads the provider id and distinguishes an operator block from acceptance without resending', async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ success: true, messageId: [123] }))
    .mockResolvedValueOnce(
      Response.json({
        success: true,
        data: [
          { id: 123, statusCode: 8 },
          { id: 567, statusCode: 0 },
          { id: 999, statusCode: 8 },
        ],
      }),
    );
  vi.stubGlobal('fetch', fetcher);
  const sms = createSmsAdapter({ ...config(), SMS_SENDER: '300000' });
  expect(
    await sms.send({
      template: 'program-published',
      mobile: '09123456789',
      parameters: {},
      idempotencyKey: 'test',
    }),
  ).toEqual({ providerId: '123' });
  expect(await sms.blockedIds!(['123', '567'])).toEqual(new Set(['123']));
  expect(fetcher.mock.calls.map(([url]) => url.split('/').pop())).toEqual(['SendSms', 'getstatus']);
  expect(JSON.parse(fetcher.mock.calls[1]![1].body)).toEqual({ MessageId: ['123', '567'] });
});
