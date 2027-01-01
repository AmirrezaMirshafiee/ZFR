import { mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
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
  if (config.FILE_STORAGE === 'local') {
    const root = resolve(config.LOCAL_STORAGE_DIR);
    const path = (key: string) => {
      if (!/^(?:avatar|receipt|media|pdf|progress)\/[a-zA-Z0-9-]+\.[a-z]+$/.test(key))
        throw new Error('INVALID_FILE_KEY');
      return resolve(root, key);
    };
    return {
      async put(key, body) {
        const target = path(key);
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, body, { mode: 0o600 });
      },
      async read(key) {
        return readFile(path(key));
      },
      async remove(key) {
        await rm(path(key), { force: true });
      },
      async signedUrl() {
        throw new Error('LOCAL_FILE_REQUIRES_AUTHORIZATION');
      },
    };
  }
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
    async backupRead(key) {
      const result = await requireClient().send(
        new GetObjectCommand({ Bucket: config.S3_BUCKET, Key: key }),
      );
      if (!result.Body) throw new Error('BACKUP_FILE_MISSING');
      return Buffer.from(await result.Body.transformToByteArray());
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
