import { currentFreeze, finishDueFreezes } from './freeze.js';
import { getStudio } from '../settings/studio.js';
import mongoose from 'mongoose';
import { addDays, tehranDate } from '@zfr/shared';
import { User } from '../../core/models.js';
import { BillingPeriod } from './models.js';
import { notify } from '../notifications/notify.js';

export async function scheduleReminders(now = new Date()) {
  const today = tehranDate(now);
  await finishDueFreezes(today);
  await BillingPeriod.updateMany(
    { status: 'active', endDate: { $lt: today } },
    { $set: { status: 'expired' } },
  );
  const { reminderDays } = await getStudio();
  const windows = reminderDays.map((days) => addDays(today, days));
  const candidates = BillingPeriod.find({
    status: 'active',
    endDate: { $in: windows },
    startDate: { $lte: today },
  }).cursor();
  for await (const candidate of candidates) {
    await mongoose.connection.transaction(async (session) => {
      const user = await User.findOne({
        _id: candidate.studentId,
        role: 'student',
        status: 'active',
      }).session(session);
      if (
        !user ||
        (await currentFreeze(String(user._id), today, session)) ||
        !(await BillingPeriod.exists({ _id: candidate._id, endDate: candidate.endDate }).session(
          session,
        ))
      )
        return;
      if (
        await BillingPeriod.exists({
          studentId: user._id,
          endDate: { $gt: candidate.endDate },
        }).session(session)
      )
        return;
      const days = reminderDays[windows.indexOf(candidate.endDate)]!;
      const message = days
        ? 'تا پایان عضویت شما ' + days.toLocaleString('fa-IR') + ' روز باقی مانده است.'
        : 'امروز آخرین روز عضویت شماست.';
      await notify(
        session,
        user._id,
        'membership.reminder',
        message,
        'renewal:' + candidate._id + ':d' + days + ':' + candidate.endDate,
        {
          name: user.name,
          mobile: user.mobile,
          template: 'membership-reminder',
          periodId: String(candidate._id),
          reminderDate: today,
          periodEnd: candidate.endDate,
        },
      );
    });
  }
}
