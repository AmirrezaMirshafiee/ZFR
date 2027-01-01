import { BodyMeasurement } from '../modules/progress/models.js';
import { WorkoutLog } from '../modules/training/workout-model.js';
import { SmsDaily } from './operations.js';
import { Studio } from '../modules/settings/studio.js';
import { Preference, Subscription } from '../modules/notifications/push.js';
import { DownloadLog } from '../modules/files/routes.js';
import { Delivery } from '../modules/notifications/delivery.js';
import { Settings, PaymentModel } from '../modules/billing/models.js';
import {
  ExerciseModel,
  Assignment,
  Version,
  Template,
  AccessGrant,
  BillingPeriod,
  Notification,
} from '../modules/training/models.js';
import { MembershipFreeze } from '../modules/billing/models.js';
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
      Preference,
      WorkoutLog,
      BodyMeasurement,
      MembershipFreeze,
      Subscription,
      DownloadLog,
      Settings,
      Studio,
      SmsDaily,
      PaymentModel,
      Delivery,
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
