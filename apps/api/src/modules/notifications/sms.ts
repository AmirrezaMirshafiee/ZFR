import type { Config } from '../../core/config.js';
export type SmsMessage = {
  mobile: string;
  template: string;
  parameters: Record<string, string>;
  idempotencyKey: string;
};
export interface SmsAdapter {
  available: boolean;
  send(message: SmsMessage): Promise<void>;
}
// The gateway must deduplicate Idempotency-Key, including after timeouts.
export function createSmsAdapter(config: Config): SmsAdapter {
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
