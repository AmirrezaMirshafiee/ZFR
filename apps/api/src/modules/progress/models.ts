import { Schema, model } from 'mongoose';
const schema = new Schema(
  {
    studentId: { type: Schema.Types.ObjectId, required: true },
    authorId: { type: Schema.Types.ObjectId, required: true },
    author: { type: String, required: true, enum: ['student', 'coach'] },
    date: { type: String, required: true },
    values: { type: Schema.Types.Mixed, required: true },
    note: { type: String, default: '' },
    feedback: { type: String, default: '' },
    revision: { type: Number, default: 0 },
  },
  { timestamps: true },
);
schema.index({ studentId: 1, date: -1 }, { unique: true });
export const BodyMeasurement = model('BodyMeasurement', schema);
