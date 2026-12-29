import type { SmsInfo } from '@zfr/shared';
import { z } from 'zod';
import type { Config } from '../../core/config.js';
export type SmsMessage = {
  mobile: string;
  template: string;
  parameters: Record<string, string>;
  idempotencyKey: string;
};
export interface SmsAdapter {
  available: boolean;
  retrySafe?: boolean;
  requestCode?(mobile: string): Promise<void>;
  verifyCode?(mobile: string, code: string): Promise<boolean>;
  send(message: SmsMessage): Promise<void | { providerId: string }>;
  blockedIds?(ids: string[]): Promise<Set<string>>;
}
// The gateway must deduplicate Idempotency-Key, including after timeouts.
export function createSmsAdapter(config: Config, readSender?: () => Promise<string>): SmsAdapter {
  if (config.SMS_PROVIDER === 'limo') {
    async function call(path: string, body: unknown) {
      const data: unknown = await limo(config, path, body);
      if (
        !data ||
        typeof data !== 'object' ||
        !('success' in data) ||
        typeof data.success !== 'boolean'
      )
        throw new Error('SMS_INVALID_RESPONSE');
      return data as { success: boolean; messageId?: unknown };
    }
    return {
      available: Boolean(config.SMS_KEY),
      retrySafe: false,
      async requestCode(mobile) {
        if (!(await call('sendcode', { Mobile: mobile, Footer: config.SMS_FOOTER })).success)
          throw new Error('SMS_DELIVERY_FAILED');
      },
      async verifyCode(mobile, code) {
        return (await call('CheckCode', { Mobile: mobile, Code: code })).success;
      },
      async blockedIds(ids) {
        const requested = new Set(ids);
        if (!ids.length) return new Set();
        const response = z
          .object({
            success: z.literal(true),
            data: z.array(
              z.object({
                id: z.union([z.string(), z.number()]),
                statusCode: z.union([z.string(), z.number()]),
              }),
            ),
          })
          .parse(await limo(config, 'getstatus', { MessageId: ids }));
        // Code 8 means operator blocked. Do not infer delivery from any other code.
        return new Set(
          response.data
            .filter((row) => String(row.statusCode) === '8' && requested.has(String(row.id)))
            .map((row) => String(row.id)),
        );
      },
      async send(message) {
        let result;
        const templates: Record<string, [string | undefined, string]> = {
          'program-published': [
            config.SMS_PROGRAM_PATTERN,
            'برنامه تمرینی شما به‌روز شد. برای مشاهده به پنل خود مراجعه کنید.',
          ],
          'payment-approved': [
            config.SMS_PAYMENT_APPROVED_PATTERN,
            'عضویت شما تمدید شد. جزئیات را در بخش پرداخت ببینید.',
          ],
          'payment-rejected': [
            config.SMS_PAYMENT_REJECTED_PATTERN,
            'رسید شما تأیید نشد. دلیل را در بخش پرداخت ببینید.',
          ],
          'payment-partial': [
            config.SMS_PAYMENT_PARTIAL_PATTERN,
            'پرداخت شما ناقص است. برای تمدید با مربی تماس بگیرید.',
          ],
          'membership-reminder': [
            config.SMS_RENEWAL_PATTERN,
            'عضویت شما رو به پایان است. برای تمدید به پنل خود مراجعه کنید.',
          ],
        };
        const template = templates[message.template];
        if (!template) throw new Error('SMS_TEMPLATE_REQUIRED');
        const [pattern, text] = template;
        if (pattern)
          result = await call('sendpatternmessage', {
            OtpId: Number(pattern),
            ReplaceToken: [message.parameters.name || 'شاگرد'],
            MobileNumber: message.mobile,
            Send: true,
          });
        else {
          const sender = (await readSender?.()) || config.SMS_SENDER;
          if (!sender) throw new Error('SMS_TEMPLATE_REQUIRED');
          result = await call('SendSms', {
            SenderNumber: sender,
            MobileNumber: [message.mobile],
            Message: 'تیم ظفر — ' + text,
            SendToBlocksNumber: false,
          });
        }
        if (!result.success) throw new Error('SMS_DELIVERY_FAILED');
        const id = Array.isArray(result.messageId) ? result.messageId[0] : result.messageId;
        if (
          (typeof id === 'string' || typeof id === 'number') &&
          /^[1-9]\d{0,30}$/.test(String(id))
        )
          return { providerId: String(id) };
      },
    };
  }
  return {
    available: Boolean(config.SMS_ENDPOINT && config.SMS_TOKEN),
    async send(message) {
      if (!config.SMS_ENDPOINT || !config.SMS_TOKEN) throw new Error('SMS_UNAVAILABLE');
      const response = await fetch(config.SMS_ENDPOINT, {
        method: 'POST',
        signal: AbortSignal.timeout(10000),
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.SMS_TOKEN}`,
          'Idempotency-Key': message.idempotencyKey,
        },
        body: JSON.stringify(message),
      });
      if (!response.ok) throw new Error('SMS_DELIVERY_FAILED');
    },
  };
}

async function limo(config: Config, path: string, body: unknown): Promise<unknown> {
  if (!config.SMS_KEY) throw new Error('SMS_UNAVAILABLE');
  const response = await fetch('https://api.limosms.com/api/' + path, {
    method: 'POST',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json', ApiKey: config.SMS_KEY },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error('SMS_DELIVERY_UNCONFIRMED');
  return response.json();
}
const metric = z
  .union([z.number(), z.string().trim().min(1)])
  .transform(Number)
  .pipe(z.number().finite().nonnegative());
export async function smsInfo(config: Config): Promise<SmsInfo> {
  const info: SmsInfo = {
    connected: false,
    credit: null,
    smsCount: null,
    rates: [],
    patternCount: null,
    sender: Boolean(config.SMS_SENDER),
    configured: Object.entries({
      'انتشار برنامه': config.SMS_PROGRAM_PATTERN,
      'تأیید پرداخت': config.SMS_PAYMENT_APPROVED_PATTERN,
      'رد رسید': config.SMS_PAYMENT_REJECTED_PATTERN,
      'پرداخت ناقص': config.SMS_PAYMENT_PARTIAL_PATTERN,
      'یادآوری عضویت': config.SMS_RENEWAL_PATTERN,
    })
      .filter(([, id]) => !!id)
      .map(([label]) => label),
  };
  if (config.SMS_PROVIDER !== 'limo' || !config.SMS_KEY) return info;
  const [balance, patterns] = await Promise.all([
    limo(config, 'getcurrentcredit', {}),
    limo(config, 'GetPatterns', {}),
  ]);
  const { result } = z
    .object({
      success: z.literal(true),
      result: z.object({
        credit: metric,
        userSmsPrice: z.record(z.string(), z.unknown()),
        smsCount: metric,
      }),
    })
    .parse(balance);
  const list = z.object({ success: z.literal(true), data: z.array(z.unknown()) }).parse(patterns);
  return {
    ...info,
    connected: true,
    credit: result.credit,
    smsCount: result.smsCount,
    rates: [
      '1000',
      '2000',
      '3000',
      '50001',
      '50002',
      '9000',
      'Simcard',
      'IdehPayam',
      'AryanTel',
      'Asanak',
    ].flatMap((operator) => {
      const price = metric.safeParse(result.userSmsPrice['op_' + operator]);
      return price.success && price.data > 0 ? [{ operator, rial: price.data }] : [];
    }),
    patternCount: list.data.length,
  };
}
