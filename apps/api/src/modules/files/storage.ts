import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { Config } from '../../core/config.js';
import { AppError } from '../../core/errors.js';
import type { FileStorage } from './routes.js';
export function createStorage(config: Config): FileStorage {
  const ready = Boolean(config.S3_ACCESS_KEY && config.S3_SECRET_KEY);
  const client = ready
    ? new S3Client({
        region: config.S3_REGION,
        endpoint: config.S3_ENDPOINT || undefined,
        forcePathStyle: Boolean(config.S3_ENDPOINT),
        credentials: { accessKeyId: config.S3_ACCESS_KEY!, secretAccessKey: config.S3_SECRET_KEY! },
      })
    : undefined;
  function requireClient() {
    if (!client)
      throw new AppError(503, 'STORAGE_UNAVAILABLE', 'سرویس فایل هنوز پیکربندی نشده است.');
    return client;
  }
  return {
    async put(key, body, mime) {
      await requireClient().send(
        new PutObjectCommand({ Bucket: config.S3_BUCKET, Key: key, Body: body, ContentType: mime }),
      );
    },
    async remove(key) {
      await requireClient().send(new DeleteObjectCommand({ Bucket: config.S3_BUCKET, Key: key }));
    },
    async signedUrl(key, mime) {
      return getSignedUrl(
        requireClient(),
        new GetObjectCommand({
          Bucket: config.S3_BUCKET,
          Key: key,
          ResponseContentType: mime,
          ResponseContentDisposition: 'attachment',
          ResponseCacheControl: 'private, no-store',
        }),
        { expiresIn: 300 },
      );
    },
  };
}
