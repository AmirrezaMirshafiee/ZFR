import { Schema, model } from 'mongoose';
const schema = new Schema(
  {
    studentId: { type: Schema.Types.ObjectId, required: true },
    versionId: { type: Schema.Types.ObjectId, required: true },
    dayId: { type: String, required: true },
    title: { type: String, required: true },
    dayTitle: { type: String, required: true },
    movements: { type: Schema.Types.Mixed, required: true },
    blocks: { type: Schema.Types.Mixed, required: true },
    open: { type: Boolean, default: true },
    progress: { type: Schema.Types.Mixed, required: true },
    revision: { type: Number, default: 0 },
    elapsedMs: { type: Number, default: 0 },
    runningSince: { type: Date, default: Date.now },
    finishedAt: Date,
  },
  { timestamps: true },
);
schema.index(
  { studentId: 1, versionId: 1, dayId: 1 },
  { unique: true, partialFilterExpression: { open: true } },
);
schema.index({ studentId: 1, open: 1, finishedAt: -1 });
export const WorkoutLog = model('WorkoutLog', schema);
