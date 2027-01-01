import { Schema, model } from 'mongoose';
const opts = { timestamps: true } as const;
export const ExerciseModel = model(
  'Exercise',
  new Schema(
    {
      catalogId: { type: String, unique: true, sparse: true },
      purpose: { type: String, default: 'main' },
      nameFa: String,
      nameEn: String,
      searchName: String,
      primaryMuscle: String,
      equipment: String,
      difficulty: String,
      instructions: String,
      mistakes: String,
      videoUrl: String,
      mediaIds: [Schema.Types.ObjectId],
      revision: { type: Number, default: 0 },
      archivedAt: { type: Date, default: null },
    },
    opts,
  ),
);
export const Assignment = model(
  'ProgramAssignment',
  new Schema(
    {
      studentId: { type: Schema.Types.ObjectId, required: true, index: true },
      title: String,
      goal: String,
      startDate: String,
      endDate: String,
      days: { type: Schema.Types.Mixed, required: true },
      revision: { type: Number, default: 0 },
      state: { type: String, default: 'draft' },
      currentVersionId: { type: Schema.Types.ObjectId, default: null },
    },
    opts,
  ),
);
const version = new Schema(
  {
    assignmentId: { type: Schema.Types.ObjectId, required: true },
    studentId: { type: Schema.Types.ObjectId, required: true, index: true },
    number: { type: Number, required: true },
    snapshot: { type: Schema.Types.Mixed, required: true },
    guides: Schema.Types.Mixed,
    pdfStyle: { type: Schema.Types.Mixed, select: false },
    studentName: String,
    coachName: String,
    publishedAt: { type: Date, default: Date.now },
    status: { type: String, default: 'published' },
    pdfStatus: { type: String, default: 'queued' },
    pdfFileId: { type: Schema.Types.ObjectId, default: null },
  },
  opts,
);
version.index({ assignmentId: 1, number: 1 }, { unique: true });
export const Version = model('ProgramVersion', version);
export const Template = model(
  'ProgramTemplate',
  new Schema(
    { title: String, days: Schema.Types.Mixed, revision: { type: Number, default: 0 } },
    opts,
  ),
);
export { BillingPeriod } from '../billing/models.js';
const grant = new Schema({
  studentId: { type: Schema.Types.ObjectId, required: true },
  versionId: { type: Schema.Types.ObjectId, required: true },
  billingPeriodId: { type: Schema.Types.ObjectId, required: true },
  grantedAt: { type: Date, default: Date.now },
});
grant.index({ studentId: 1, versionId: 1 }, { unique: true });
grant.index({ versionId: 1 });
export const AccessGrant = model('AccessGrant', grant);
const notice = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, index: true },
    type: String,
    message: String,
    versionId: Schema.Types.ObjectId,
    studentId: Schema.Types.ObjectId,
    dedupeKey: { type: String, unique: true },
    readAt: { type: Date, default: null },
  },
  opts,
);
notice.index({ userId: 1, readAt: 1, createdAt: -1 });
export const Notification = model('Notification', notice);
