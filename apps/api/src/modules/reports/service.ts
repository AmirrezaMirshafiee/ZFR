import { z } from 'zod';
import {
  addDays,
  debtBalance,
  dateOnlySchema,
  formatPersianDate,
  membershipLabels,
  membershipState,
  methodLabels,
  monthStart,
  normalizeSearch,
  reportFilters,
  reportKinds,
  studentTypeLabels,
  tehranDate,
  type Dashboard,
  type ReportKind,
  type ReportRow,
} from '@zfr/shared';
import { byName, listQuery } from '../../core/list.js';
import { BillingPeriod, PaymentModel, MembershipFreeze } from '../billing/models.js';
import { StudentProfile } from '../students/models.js';
import { AccessGrant, Assignment, Notification, Version } from '../training/models.js';
import { Audit } from '../../core/models.js';
import { AppError } from '../../core/errors.js';

const day = dateOnlySchema.refine((s) => s >= '1900-01-01' && s <= '2200-12-31');
export const reportQuery = listQuery.extend({
  sort: byName,
  from: day.optional(),
  to: day.optional(),
  filter: z.string().max(20).optional(),
});
type Query = z.infer<typeof reportQuery>;
export const reportKind = z.enum(reportKinds);
function profile(id: unknown) {
  return '/coach/students/' + id;
}
function interval(from: string, to: string) {
  return { $gte: from, $lte: to };
}
function validate(kind: ReportKind, q: Query) {
  if (q.filter && !Object.hasOwn(reportFilters[kind], q.filter))
    throw new AppError(422, 'VALIDATION', 'فیلتر معتبر نیست.');
  if (
    (q.from || q.to) &&
    (!q.from || !q.to || q.from > q.to || q.to > addDays(q.from, 365) || kind === 'students')
  )
    throw new AppError(422, 'VALIDATION', 'بازه باید بین یک تا ۳۶۶ روز باشد.');
}
async function payments(from: string, to: string, debtors = false, filter?: string) {
  const records = await PaymentModel.find({
    paidAt: interval(from, to),
    method: { $ne: 'free' },
    status: debtors ? 'partial' : { $in: ['approved', 'partial'] },
  })
    .select(
      'studentId studentName paidAt amount amountDueSnapshot discount status method trackingNo settledAmount debtId',
    )
    .lean();
  const exceptions = await BillingPeriod.find({
    kind: 'exception',
    paymentId: { $in: records.filter((p) => p.status === 'partial').map((p) => p._id) },
  })
    .select('paymentId studentId')
    .lean();
  const allowed = new Map(exceptions.map((p) => [String(p.paymentId), String(p.studentId)]));
  const rows: ReportRow[] = [];
  for (const p of records) {
    const exception = allowed.get(String(p._id)) === String(p.studentId);
    if (!debtors && p.status !== 'approved' && !exception) continue;
    const category = debtors && exception ? 'exception' : p.status;
    const amount = debtors ? debtBalance(p) : p.amount;
    if (!amount || (filter && filter !== category)) continue;
    rows.push({
      id: String(p._id),
      name: p.studentName,
      date: p.paidAt,
      label: reportFilters[debtors ? 'debtors' : 'income'][category]!,
      detail: [p.debtId ? 'پرداخت بدهی' : '', methodLabels[p.method], p.trackingNo]
        .filter(Boolean)
        .join(' · '),
      amount,
      href: debtors ? '/coach/payments?debt=' + p._id : profile(p.studentId),
    });
  }
  return rows;
}
async function students(today: string) {
  const [people, terms, programs, holds] = await Promise.all([
    StudentProfile.find({ archivedAt: null }).select('userId name type createdAt').lean(),
    BillingPeriod.aggregate<{ _id: string; through: string }>([
      { $group: { _id: '$studentId', through: { $max: '$endDate' } } },
    ]),
    Version.aggregate<{ _id: string }>([
      {
        $match: {
          status: 'published',
          'snapshot.startDate': { $lte: today },
          'snapshot.endDate': { $gte: today },
        },
      },
      {
        $lookup: {
          from: AccessGrant.collection.name,
          localField: '_id',
          foreignField: 'versionId',
          as: 'access',
        },
      },
      { $match: { $expr: { $in: ['$studentId', '$access.studentId'] } } },
      { $group: { _id: '$studentId' } },
    ]),
    MembershipFreeze.find({ open: true, dueOn: { $gt: today } })
      .select('studentId status resumeDate')
      .lean(),
  ]);
  const holdByStudent = new Map(holds.map((row) => [String(row.studentId), row]));
  const through = new Map(terms.map((t) => [String(t._id), t.through]));
  const current = new Set(programs.map((p) => String(p._id)));
  return people.map((s) => {
    const id = String(s.userId),
      end = through.get(id) || null,
      hold = holdByStudent.get(id),
      state = hold?.status === 'frozen' ? 'frozen' : membershipState(today, end);
    const flags: string[] = [s.type, state];
    if (hold?.status === 'pending') flags.push('freezeRequested');
    if (state === 'expiring') flags.push('active');
    if (!current.has(id)) flags.push('missing');
    return {
      flags,
      row: {
        id,
        name: s.name,
        date: tehranDate(s.createdAt),
        label: membershipLabels[state],
        detail: [
          studentTypeLabels[s.type],
          hold
            ? (hold.status === 'pending' ? 'درخواست فریز تا ' : 'بازگشت ') +
              formatPersianDate(hold.resumeDate)
            : '',
          end ? 'تا ' + formatPersianDate(end) : '',
          !current.has(id) ? 'بدون برنامه جاری' : '',
        ]
          .filter(Boolean)
          .join(' · '),
        href: profile(id),
        amount: null,
      },
    };
  });
}
async function programs(from: string, to: string, filter?: string) {
  const [plans, failed] = await Promise.all([
    Assignment.find({ startDate: interval(from, to) })
      .select('studentId title startDate state')
      .lean(),
    failedPrograms(),
  ]);
  const names = await studentNames(plans);
  return plans
    .filter(
      (p) => !filter || (filter === 'failed' ? failed.has(String(p._id)) : p.state === filter),
    )
    .map((p) => ({
      id: String(p._id),
      name: names.get(String(p.studentId)) || 'شاگرد',
      date: p.startDate!,
      label: reportFilters.programs[p.state] || p.state,
      detail: (p.title || '') + (failed.has(String(p._id)) ? ' · خطای PDF' : ''),
      amount: null,
      href: '/coach/programs/' + p._id,
    }));
}
async function failedPrograms() {
  return new Set(
    (await Version.distinct('assignmentId', { pdfStatus: 'failed', status: 'published' })).map(
      String,
    ),
  );
}
async function studentNames(rows: { studentId: unknown }[]) {
  const names = await StudentProfile.find({ userId: { $in: rows.map((r) => String(r.studentId)) } })
    .select('userId name')
    .lean();
  return new Map(names.map((s) => [String(s.userId), s.name]));
}
async function renewals(from: string, to: string, filter?: string) {
  const periods = await BillingPeriod.find({
    startDate: interval(from, to),
    ...(filter ? { kind: z.enum(['paid', 'free', 'exception']).parse(filter) } : {}),
  })
    .select('studentId startDate endDate kind')
    .lean();
  const [names, first] = await Promise.all([
    studentNames(periods),
    BillingPeriod.aggregate<{ _id: string; start: string }>([
      { $match: { studentId: { $in: periods.map((p) => p.studentId) } } },
      { $group: { _id: '$studentId', start: { $min: '$startDate' } } },
    ]),
  ]);
  const starts = new Map(first.map((p) => [String(p._id), p.start]));
  return periods
    .filter((p) => starts.get(String(p.studentId)) !== p.startDate)
    .map((p) => ({
      id: String(p._id),
      name: names.get(String(p.studentId)) || 'شاگرد',
      date: p.startDate,
      label: reportFilters.renewals[p.kind]!,
      detail: 'تا ' + formatPersianDate(p.endDate),
      amount: null,
      href: profile(p.studentId),
    }));
}
function total(rows: ReportRow[]) {
  return rows.reduce((acc, r) => acc + (r.amount ?? 0), 0);
}
export async function report(kind: ReportKind, q: Query) {
  validate(kind, q);
  const today = tehranDate(),
    from = q.from ?? (kind === 'debtors' ? '1900-01-01' : monthStart(today)),
    to = q.to ?? today;
  const rows =
    kind === 'students'
      ? (await students(today))
          .filter((s) => !q.filter || s.flags.includes(q.filter))
          .map((s) => s.row)
      : kind === 'programs'
        ? await programs(q.from ?? '1900-01-01', q.to ?? '2200-12-31', q.filter)
        : kind === 'renewals'
          ? await renewals(from, to, q.filter)
          : await payments(from, to, kind === 'debtors', q.filter);
  const term = normalizeSearch(q.q);
  const items = rows.filter(
    (r) => !term || normalizeSearch([r.name, r.label, r.detail].join(' ')).includes(term),
  );
  const direction = q.sort === 'oldest' ? 1 : -1;
  items.sort(
    (a, b) =>
      (q.sort === 'name'
        ? a.name.localeCompare(b.name, 'fa')
        : direction * a.date.localeCompare(b.date)) || direction * a.id.localeCompare(b.id),
  );
  return { items, amount: kind === 'debtors' || kind === 'income' ? total(items) : null };
}
const events: Record<string, string> = {
  'student.created': 'شاگرد جدید ثبت شد.',
  'student.updated': 'پروفایل شاگرد به‌روز شد.',
  'program.published': 'نسخه جدید برنامه منتشر شد.',
  'payment.settlement': 'واریز بابت بدهی ثبت شد.',
  'payment.approved': 'پرداخت تأیید شد.',
  'payment.free': 'دوره رایگان ثبت شد.',
  'payment.exception': 'تمدید با مجوز ثبت شد.',
  'payment.rejected': 'رسید رد شد.',
  'payment.partial': 'پرداخت ناقص ثبت شد.',
  'settings.updated': 'تنظیمات تیم به‌روز شد.',
  'billing.settings': 'اطلاعات واریز یا شهریه تغییر کرد.',
};
async function recentActivity(userId: string) {
  const [notices, actions] = await Promise.all([
    Notification.find({ userId })
      .select('message createdAt')
      .sort({ createdAt: -1 })
      .limit(5)
      .lean(),
    Audit.find({ actorId: userId, action: { $in: Object.keys(events) } })
      .select('action at')
      .sort({ at: -1 })
      .limit(5)
      .lean(),
  ]);
  return [
    ...notices.map((n) => ({
      id: String(n._id),
      message: n.message || '',
      createdAt: n.createdAt.toISOString(),
    })),
    ...actions.map((a) => ({
      id: String(a._id),
      message: events[a.action]!,
      createdAt: a.at.toISOString(),
    })),
  ]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 5);
}
export async function dashboard(userId: string): Promise<Dashboard> {
  const today = tehranDate(),
    start = monthStart(today),
    week = addDays(today, -6);
  const [people, income, pending, ready, failed, activity] = await Promise.all([
    students(today),
    payments(week < start ? week : start, today),
    PaymentModel.countDocuments({ status: 'pending' }),
    Assignment.countDocuments({ state: 'ready' }),
    failedPrograms(),
    recentActivity(userId),
  ]);
  const count = (flag: string) => people.filter((p) => p.flags.includes(flag)).length;
  const month = income.filter((p) => p.date >= start);
  const dayTotal = (date: string) => total(income.filter((p) => p.date === date));
  return {
    today,
    daily: dayTotal(today),
    monthly: total(month),
    receipts: month.length,
    counts: {
      total: people.length,
      active: count('active'),
      expired: count('expired'),
      expiring: count('expiring'),
      frozen: count('frozen'),
      freezeRequested: count('freezeRequested'),
      missing: count('missing'),
      online: count('online'),
      in_person: count('in_person'),
      pending,
      ready,
      failed: failed.size,
    },
    trend: Array.from({ length: 7 }, (_, i) => {
      const date = addDays(week, i);
      return { date, amount: dayTotal(date) };
    }),
    activity,
  };
}
