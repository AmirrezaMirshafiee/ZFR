import { Schema, model } from 'mongoose';
const id = Schema.Types.ObjectId;
export const Settings = model(
  'BillingSettings',
  new Schema(
    {
      key: { type: String, required: true, unique: true },
      revision: { type: Number, required: true },
      defaultFee: { type: Number, default: null },
      card: {
        type: new Schema(
          { number: String, holder: String, bank: String, note: String },
          { _id: false },
        ),
        default: null,
      },
    },
    { timestamps: true },
  ),
);
const payment = new Schema(
  {
    studentId: { type: id, required: true },
    studentName: { type: String, required: true },
    amount: { type: Number, required: true, min: 0 },
    amountDueSnapshot: { type: Number, required: true, min: 0 },
    months: { type: Number, required: true },
    paidAt: { type: String, required: true },
    trackingNo: { type: String, default: '', index: true },
    cardLast4: String,
    receiptFileId: id,
    receiptMime: String,
    method: { type: String, required: true, enum: ['card', 'cash', 'pos', 'transfer', 'free'] },
    status: { type: String, required: true, enum: ['pending', 'approved', 'rejected', 'partial'] },
    reason: String,
    discount: { type: Number, default: 0 },
    reviewedAt: Date,
    reviewedBy: id,
    requestId: String,
    debtId: { type: id, index: true, sparse: true },
    settledAmount: { type: Number, min: 0, default: 0 },
    settledAt: Date,
  },
  { timestamps: true },
);
payment.index({ studentId: 1 }, { unique: true, partialFilterExpression: { status: 'pending' } });
payment.index({ receiptFileId: 1 }, { unique: true, sparse: true });
payment.index({ requestId: 1 }, { unique: true, sparse: true });
payment.index({ studentId: 1, createdAt: -1 });
payment.index({ status: 1, createdAt: -1 });
payment.index({ status: 1, paidAt: 1 });
export const PaymentModel = model('Payment', payment);

const period = new Schema(
  {
    studentId: { type: id, required: true },
    startDate: { type: String, required: true },
    endDate: { type: String, required: true },
    status: { type: String, enum: ['active', 'expired'], default: 'active' },
    paymentId: id,
    amountDue: Number,
    discount: Number,
    kind: { type: String, enum: ['paid', 'free', 'exception'], default: 'paid' },
    reason: String,
    createdBy: id,
  },
  { timestamps: true },
);
period.index({ studentId: 1, startDate: 1 }, { unique: true });
period.index({ paymentId: 1 }, { unique: true, sparse: true });
period.index({ endDate: 1, studentId: 1 });
export const BillingPeriod = model('BillingPeriod', period);
