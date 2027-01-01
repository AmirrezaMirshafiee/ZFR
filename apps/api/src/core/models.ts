import { Schema, model } from 'mongoose';
const userSchema = new Schema(
  {
    name: { type: String, required: true },
    mobile: { type: String, required: true, unique: true },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ['coach', 'assistant', 'student'], required: true },
    permissions: { type: [String], default: [] },
    status: { type: String, enum: ['active', 'inactive', 'archived'], default: 'active' },
    mustChangePassword: { type: Boolean, default: true },
    progressRevision: { type: Number, default: 0 },
    billingRevision: { type: Number, default: 0 },
    authVersion: { type: Number, default: 0 },
    archivedAt: Date,
  },
  { timestamps: true },
);
export const User = model('User', userSchema);
export const Session = model(
  'Session',
  new Schema(
    {
      tokenHash: { type: String, required: true, unique: true },
      userId: { type: Schema.Types.ObjectId, required: true, index: true },
      csrfToken: { type: String, required: true },
      authVersion: { type: Number, required: true },
      expiresAt: { type: Date, required: true, expires: 0 },
    },
    { timestamps: true },
  ),
);
export const Audit = model(
  'AuditLog',
  new Schema({
    actorId: Schema.Types.ObjectId,
    action: { type: String, required: true },
    target: String,
    at: { type: Date, default: Date.now },
  }),
);
export const RateBucket = model(
  'RateBucket',
  new Schema({
    key: { type: String, required: true, unique: true },
    count: { type: Number, default: 0 },
    expiresAt: { type: Date, required: true, expires: 0 },
  }),
);
export const Otp = model(
  'OtpCode',
  new Schema({
    mobile: { type: String, required: true, unique: true },
    provider: { type: String, default: 'local' },
    purpose: { type: String, default: 'reset' },
    userId: { type: Schema.Types.ObjectId, default: null },
    authVersion: { type: Number, required: true },
    codeHash: { type: String, required: true, select: false },
    expiresAt: { type: Date, required: true, expires: 0 },
    attempts: { type: Number, default: 0 },
    requestedAt: { type: Date, default: Date.now },
  }),
);
const privateFileSchema = new Schema(
  {
    ownerStudentId: { type: Schema.Types.ObjectId, index: true },
    uploadedBy: { type: Schema.Types.ObjectId, required: true },
    kind: { type: String, enum: ['receipt', 'pdf', 'avatar', 'media', 'progress'], required: true },
    key: { type: String, required: true, unique: true },
    mime: { type: String, required: true },
    size: { type: Number, required: true },
    progressDate: String,
    angle: { type: String, enum: ['front', 'side', 'back'] },
    shared: Boolean,
    revision: Number,
  },
  { timestamps: true },
);
privateFileSchema.index(
  { ownerStudentId: 1, progressDate: -1, angle: 1 },
  { unique: true, partialFilterExpression: { kind: 'progress' } },
);
export const PrivateFile = model('File', privateFileSchema);
export const Outbox = model(
  'Outbox',
  new Schema(
    {
      event: { type: String, required: true },
      payload: { type: Schema.Types.Mixed, required: true },
      dedupeKey: { type: String, required: true, unique: true },
      status: {
        type: String,
        enum: ['pending', 'processing', 'sent', 'failed', 'cancelled'],
        default: 'pending',
      },
      attempts: { type: Number, default: 0 },
      runAt: { type: Date, default: Date.now },
      lockedUntil: Date,
      lastError: String,
    },
    { timestamps: true, minimize: false },
  ),
);
