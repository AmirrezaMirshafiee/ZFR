import { seedExercises } from './modules/training/catalog.js';
import mongoose from 'mongoose';
import { mobileSchema, passwordSchema } from '@zfr/shared';
import { loadConfig } from './core/config.js';
import { connectDb } from './core/db.js';
import { User, Audit } from './core/models.js';
import { hashPassword } from './core/security.js';
const config = loadConfig();
const mobile = mobileSchema.parse(process.env.COACH_MOBILE),
  password = passwordSchema.parse(process.env.COACH_PASSWORD);
await connectDb(config.MONGODB_URI);
try {
  const existing = await User.findOne({ mobile });
  if (existing) {
    if (existing.role !== 'coach')
      throw new Error('Mobile is already assigned to a non-coach account');
    console.info('Coach already exists; credentials were not changed.');
  } else {
    const passwordHash = await hashPassword(password);
    await mongoose.connection.transaction(async (session) => {
      const [user] = await User.create(
        [
          {
            name: process.env.COACH_NAME || 'ارسلان ظفر',
            mobile,
            passwordHash,
            role: 'coach',
            mustChangePassword: true,
          },
        ],
        { session },
      );
      await Audit.create(
        [{ actorId: user!._id, action: 'auth.coach-seeded', target: String(user!._id) }],
        { session },
      );
    });
    console.info('Coach created. Password change is required on first login.');
  }
  console.info('Exercise catalog', await seedExercises());
} finally {
  await mongoose.disconnect();
}
