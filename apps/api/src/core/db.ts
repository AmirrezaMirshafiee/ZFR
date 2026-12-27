import {
  ExerciseModel,
  Assignment,
  Version,
  Template,
  AccessGrant,
  BillingPeriod,
  Notification,
} from '../modules/training/models.js';
import mongoose from 'mongoose';
import { User, Session, Audit, RateBucket, Otp, PrivateFile, Outbox } from './models.js';
import { StudentProfile, CoachNote } from '../modules/students/models.js';
export async function connectDb(uri: string) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
  const hello = await mongoose.connection.db!.admin().command({ hello: 1 });
  if (!hello.setName) {
    await mongoose.disconnect();
    throw new Error('MongoDB replica set is required');
  }
  await Promise.all(
    [
      ExerciseModel,
      Assignment,
      Version,
      Template,
      AccessGrant,
      BillingPeriod,
      Notification,
      User,
      Session,
      Audit,
      RateBucket,
      Otp,
      PrivateFile,
      Outbox,
      StudentProfile,
      CoachNote,
    ].map((model) => model.init()),
  );
}
