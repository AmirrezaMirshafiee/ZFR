import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { loadConfig } from '../apps/api/src/core/config';
import { connectDb } from '../apps/api/src/core/db';
import { latestBackup, makeBackup, restoreBackup } from '../apps/api/src/core/backup';
import { createStorage } from '../apps/api/src/modules/files/storage';
import { PrivateFile } from '../apps/api/src/core/models';

const config = loadConfig();
try {
  if (process.argv[2] === 'create') {
    await connectDb(config.MONGODB_URI);
    console.info('Backup complete', await makeBackup(config, createStorage(config)));
  } else if (process.argv[2] === 'check') {
    const id = process.argv[3] || (await latestBackup(config));
    if (!id) throw Error('NO_BACKUP');
    const dir = await mkdtemp(join(tmpdir(), 'zfr-restore-'));
    const replica = await MongoMemoryReplSet.create({
      binary: {
        version: '8.2.2',
        ...(process.env.MONGOMS_SYSTEM_BINARY
          ? { systemBinary: process.env.MONGOMS_SYSTEM_BINARY }
          : {}),
      },
      replSet: { count: 1 },
    });
    try {
      const uri = replica.getUri('zfr_restore_check');
      const isolated = await mongoose.createConnection(uri).asPromise();
      const storage = createStorage({ ...config, FILE_STORAGE: 'local', LOCAL_STORAGE_DIR: dir });
      const result = await restoreBackup(config, id, isolated.db!, storage);
      await isolated.close();
      await connectDb(uri);
      const db = mongoose.connection.db!;
      let count = 0;
      for (const { name } of await db.listCollections().toArray())
        count += await db.collection(name).countDocuments();
      if (count !== result.documents) throw Error('RECOVERY_COUNT_MISMATCH');
      for await (const file of PrivateFile.find().cursor())
        if ((await storage.read!(file.key)).length !== file.size)
          throw Error('RECOVERY_SIZE_MISMATCH');
      console.info('Isolated restore verified', result);
    } finally {
      await mongoose.disconnect();
      await replica.stop();
      await rm(dir, { recursive: true, force: true });
    }
  } else throw Error('Specify create or check');
} finally {
  await mongoose.disconnect();
}
