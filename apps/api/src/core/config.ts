import { z } from 'zod';
const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    APP_ORIGIN: z.url().default('http://localhost:3000'),
    MONGODB_URI: z.string().regex(/^mongodb(?:\+srv)?:\/\//),
    BACKUP_DIR: z.string().optional(),
    BACKUP_KEY: z
      .string()
      .regex(/^[A-Za-z0-9+/]{43}=$/)
      .or(z.literal(''))
      .optional(),
    SESSION_DAYS: z.coerce.number().int().min(1).max(30).default(7),
    FILE_STORAGE: z.enum(['s3', 'local']).default('s3'),
    LOCAL_STORAGE_DIR: z.string().default('.local/files'),
    S3_ENDPOINT: z.union([z.url(), z.literal('')]).optional(),
    S3_REGION: z.string().default('us-east-1'),
    S3_BUCKET: z.string().default('zfr-private'),
    S3_ACCESS_KEY: z.string().optional(),
    S3_SECRET_KEY: z.string().optional(),
    VAPID_SUBJECT: z
      .string()
      .regex(/^(?:https:\/\/[^\s]+|mailto:[^@\s]+@[^\s]+)$/)
      .or(z.literal(''))
      .optional(),
    VAPID_PUBLIC_KEY: z
      .string()
      .regex(/^(?:[A-Za-z0-9_-]{87})?$/)
      .optional(),
    VAPID_PRIVATE_KEY: z
      .string()
      .regex(/^(?:[A-Za-z0-9_-]{43})?$/)
      .optional(),
    SMS_PROVIDER: z.enum(['gateway', 'limo']).default('gateway'),
    SMS_KEY: z.string().optional(),
    SMS_FOOTER: z.string().max(80).default('تیم ظفر'),
    SMS_SENDER: z.string().optional(),
    SMS_PAYMENT_APPROVED_PATTERN: z.string().regex(/^\d*$/).optional(),
    SMS_PAYMENT_REJECTED_PATTERN: z.string().regex(/^\d*$/).optional(),
    SMS_PAYMENT_PARTIAL_PATTERN: z.string().regex(/^\d*$/).optional(),
    SMS_RENEWAL_PATTERN: z.string().regex(/^\d*$/).optional(),
    SMS_PROGRAM_PATTERN: z.string().regex(/^\d*$/).optional(),
    SMS_ENDPOINT: z.union([z.url(), z.literal('')]).optional(),
    SMS_TOKEN: z.string().optional(),
  })
  .superRefine((env, ctx) => {
    if (Boolean(env.BACKUP_DIR) !== Boolean(env.BACKUP_KEY))
      ctx.addIssue({
        code: 'custom',
        path: ['BACKUP_DIR'],
        message: 'Configure both backup directory and key',
      });
    const vapid = [env.VAPID_SUBJECT, env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY].filter(Boolean);
    if (vapid.length && vapid.length !== 3)
      ctx.addIssue({
        code: 'custom',
        path: ['VAPID_SUBJECT'],
        message: 'Configure all three VAPID settings together',
      });
    if (new URL(env.APP_ORIGIN).origin !== env.APP_ORIGIN)
      ctx.addIssue({
        code: 'custom',
        path: ['APP_ORIGIN'],
        message: 'Use an origin without path or trailing slash',
      });
    if (env.NODE_ENV === 'production' && env.FILE_STORAGE === 'local')
      ctx.addIssue({
        code: 'custom',
        path: ['FILE_STORAGE'],
        message: 'Use private S3 storage in production',
      });
    if (env.NODE_ENV === 'production' && !env.APP_ORIGIN.startsWith('https://'))
      ctx.addIssue({
        code: 'custom',
        path: ['APP_ORIGIN'],
        message: 'HTTPS required in production',
      });
    if (env.SMS_ENDPOINT && (!env.SMS_ENDPOINT.startsWith('https://') || !env.SMS_TOKEN))
      ctx.addIssue({
        code: 'custom',
        path: ['SMS_ENDPOINT'],
        message: 'SMS requires HTTPS and a token',
      });
  });
export type Config = z.infer<typeof schema>;
export function loadConfig(source: NodeJS.ProcessEnv = process.env): Config {
  return schema.parse(source);
}
