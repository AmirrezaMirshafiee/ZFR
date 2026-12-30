import mongoose from 'mongoose';
import { loadConfig } from '../apps/api/src/core/config.js';
import { connectDb } from '../apps/api/src/core/db.js';
import { seedExercises } from '../apps/api/src/modules/training/catalog.js';
try {
  await connectDb(loadConfig().MONGODB_URI);
  console.info('Exercise catalog', await seedExercises());
} finally {
  await mongoose.disconnect();
}
