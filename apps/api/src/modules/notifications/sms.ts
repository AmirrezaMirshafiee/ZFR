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
  send(message: SmsMessage): Promise<void>;
}
// The gateway must deduplicate Idempotency-Key, including after timeouts.
export function createSmsAdapter(config: Config): SmsAdapter {
  if (config.SMS_PROVIDER === 'limo') {
    async function call(path: string, body: unknown) {
      if (!config.SMS_KEY) throw new Error('SMS_UNAVAILABLE');
      const response = await fetch(`https://api.limosms.com/api/${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ApiKey: config.SMS_KEY },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error('SMS_DELIVERY_UNCONFIRMED');
      const data: unknown = await response.json();
      if (
        !data ||
        typeof data !== 'object' ||
        !('success' in data) ||
        typeof data.success !== 'boolean'
      )
        throw new Error('SMS_INVALID_RESPONSE');
      return data.success;
    }
    return {
      available: Boolean(config.SMS_KEY),
      retrySafe: false,
      async requestCode(mobile) {
        if (!(await call('sendcode', { Mobile: mobile, Footer: config.SMS_FOOTER })))
          throw new Error('SMS_DELIVERY_FAILED');
      },
      async verifyCode(mobile, code) {
        return call('CheckCode', { Mobile: mobile, Code: code });
      },
      async send(message) {
        let ok: boolean;
        if (config.SMS_PROGRAM_PATTERN)
          ok = await call('sendpatternmessage', {
            OtpId: Number(config.SMS_PROGRAM_PATTERN),
            ReplaceToken: [message.parameters.name || 'شاگرد'],
            MobileNumber: message.mobile,
            Send: true,
          });
        else if (config.SMS_SENDER)
          ok = await call('SendSms', {
            SenderNumber: config.SMS_SENDER,
            MobileNumber: [message.mobile],
            Message: 'تیم ظفر: برنامه تمرینی شما به‌روز شد. برای مشاهده به پنل خود مراجعه کنید.',
            SendToBlocksNumber: false,
          });
        else throw new Error('SMS_TEMPLATE_REQUIRED');
        if (!ok) throw new Error('SMS_DELIVERY_FAILED');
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
