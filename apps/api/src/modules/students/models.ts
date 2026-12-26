import { Schema, model } from 'mongoose';
const profileSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, required: true, unique: true },
    name: { type: String, required: true },
    searchName: { type: String, required: true },
    avatarFileId: { type: Schema.Types.ObjectId, default: null },
    birthDate: { type: String, default: null },
    type: { type: String, enum: ['in_person', 'online'], required: true },
    goal: { type: String, default: '' },
    level: { type: String, enum: ['beginner', 'intermediate', 'advanced'], default: 'beginner' },
    limitations: { type: String, default: '' },
    heightCm: { type: Number, default: null },
    weightKg: { type: Number, default: null },
    feeOverride: { type: Number, default: null },
    defaultDuration: { type: Number, default: 1 },
    revision: { type: Number, default: 0 },
    archivedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
profileSchema.index({ type: 1, createdAt: -1 });
export const StudentProfile = model('StudentProfile', profileSchema);
const noteSchema = new Schema(
  {
    studentId: { type: Schema.Types.ObjectId, required: true },
    text: { type: String, required: true },
    authorId: { type: Schema.Types.ObjectId, required: true },
    authorName: { type: String, required: true },
  },
  { timestamps: true },
);
noteSchema.index({ studentId: 1, createdAt: -1 });
export const CoachNote = model('CoachNote', noteSchema);
