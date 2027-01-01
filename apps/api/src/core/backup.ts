import mongoose from 'mongoose';
import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import { mkdir, readFile, writeFile, rename, rm, readdir } from 'node:fs/promises';
import { join, basename } from 'node:path';
import type { FileStorage } from '../modules/files/routes.js';
import { PrivateFile, Session, Otp, RateBucket } from './models.js';
import { Subscription } from '../modules/notifications/push.js';
import type { Config } from './config.js';

const { BSON } = mongoose.mongo;
const exclusion = new Set([
  Session.collection.name,
  Otp.collection.name,
  RateBucket.collection.name,
  Subscription.collection.name,
  'agendaJobs',
]);
const backupName = /^zfr-\d{13}-[0-9a-f]{16}$/;
const assetName = /^(?:avatar|receipt|pdf|media|progress)\/[a-zA-Z0-9-]+\.(?:webp|pdf)$/;
type Part = { name: string; collection: string; count: number };
type Asset = { name: string; key: string; mime: string; size: number };
type Manifest = {
  version: number;
  parts: Part[];
  assets: Asset[];
  documents: number;
  date: string;
};
function encryptionKey(config: Config) {
  if (!config.BACKUP_DIR || !config.BACKUP_KEY) throw Error('BACKUP_NOT_CONFIGURED');
  const key = Buffer.from(config.BACKUP_KEY, 'base64');
  if (key.length !== 32) throw Error('INVALID_BACKUP_KEY');
  return key;
}
function encrypt(data: Buffer, key: Buffer, label: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(label));
  const bytes = Buffer.concat([cipher.update(data), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), bytes]);
}
function decrypt(file: Buffer, key: Buffer, label: string) {
  const decipher = createDecipheriv('aes-256-gcm', key, file.subarray(0, 12));
  decipher.setAuthTag(file.subarray(12, 28));
  decipher.setAAD(Buffer.from(label));
  return Buffer.concat([decipher.update(file.subarray(28)), decipher.final()]);
}
export async function makeBackup(config: Config, storage: FileStorage) {
  const key = encryptionKey(config);
  const id = 'zfr-' + Date.now() + '-' + randomBytes(8).toString('hex');
  const parent = config.BACKUP_DIR!,
    dir = join(parent, '.partial-' + id);
  const manifest: Manifest = {
    version: 1,
    parts: [],
    assets: [],
    documents: 0,
    date: new Date().toISOString(),
  };
  const save = async (name: string, data: Buffer) =>
    writeFile(join(dir, name), encrypt(data, key, id + '/' + name), { flag: 'wx', mode: 0o600 });
  const db = mongoose.connection.db!;
  const session = await mongoose.startSession({ snapshot: true });
  try {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const collections = await db
      .listCollections({ type: 'collection' }, { nameOnly: true })
      .toArray();
    for (const { name: collection } of collections) {
      if (exclusion.has(collection) || collection.startsWith('system.')) continue;
      let rows: mongoose.mongo.Document[] = [],
        size = 0;
      const flush = async () => {
        if (!rows.length) return;
        const name = 'records-' + manifest.parts.length;
        await save(name, Buffer.from(BSON.serialize({ rows })));
        manifest.parts.push({ name, collection, count: rows.length });
        manifest.documents += rows.length;
        rows = [];
        size = 0;
      };
      for await (const row of db.collection(collection).find({}, { session, batchSize: 100 })) {
        if (collection === PrivateFile.collection.name) {
          if (!assetName.test(row.key)) throw Error('INVALID_BACKUP_ASSET');
          manifest.assets.push({
            name: 'asset-' + manifest.assets.length,
            key: row.key,
            mime: row.mime,
            size: row.size,
          });
        }
        rows.push(row);
        size += BSON.calculateObjectSize(row);
        if (rows.length >= 250 || size >= 4 * 1024 * 1024) await flush();
      }
      await flush();
    }
    for (const asset of manifest.assets) {
      const bytes = storage.read
        ? await storage.read(asset.key)
        : await storage.backupRead?.(asset.key);
      if (!bytes || bytes.length !== asset.size) throw Error('BACKUP_FILE_MISSING');
      await save(asset.name, bytes);
    }
    await save('manifest', Buffer.from(JSON.stringify(manifest)));
    await rename(dir, join(parent, id));
    return { id, documents: manifest.documents, files: manifest.assets.length };
  } catch (error) {
    await rm(dir, { recursive: true, force: true });
    throw error;
  } finally {
    await session.endSession();
  }
}
export async function latestBackup(config: Config) {
  if (!config.BACKUP_DIR) return null;
  const names = await readdir(config.BACKUP_DIR).catch((e: NodeJS.ErrnoException) => {
    if (e.code === 'ENOENT') return [];
    throw e;
  });
  return (
    names
      .filter((n) => backupName.test(n))
      .sort()
      .at(-1) ?? null
  );
}
// Restore exclusively into an empty recovery database. Indexes are created by connectDb.
export async function restoreBackup(
  config: Config,
  id: string,
  target: mongoose.mongo.Db,
  storage: FileStorage,
) {
  if (!backupName.test(id) || basename(id) !== id) throw Error('INVALID_BACKUP');
  if ((await target.listCollections().toArray()).length)
    throw Error('RESTORE_REQUIRES_EMPTY_DATABASE');
  const key = encryptionKey(config);
  const open = async (name: string) =>
    decrypt(await readFile(join(config.BACKUP_DIR!, id, name)), key, id + '/' + name);
  const manifest = JSON.parse((await open('manifest')).toString()) as Manifest;
  if (manifest.version !== 1) throw Error('BACKUP_FORMAT');
  const records = async (part: Part) => {
    const rows = BSON.deserialize(await open(part.name)).rows as mongoose.mongo.Document[];
    if (rows.length !== part.count) throw Error('BACKUP_INCOMPLETE');
    return rows;
  };
  // Authenticate every part before writing anything.
  for (const part of manifest.parts) await records(part);
  for (const asset of manifest.assets)
    if ((await open(asset.name)).length !== asset.size || !assetName.test(asset.key))
      throw Error('BACKUP_INCOMPLETE');
  for (const part of manifest.parts)
    await target.collection(part.collection).insertMany(await records(part));
  for (const asset of manifest.assets)
    await storage.put(asset.key, await open(asset.name), asset.mime);
  return { id, documents: manifest.documents, files: manifest.assets.length };
}
