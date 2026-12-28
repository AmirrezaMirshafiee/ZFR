import { mkdir, writeFile } from 'node:fs/promises';
import { renderProgramPdf } from '../apps/api/src/modules/training/pdf';
import { programSchema } from '@zfr/shared';
const snapshot = programSchema.parse({
  studentId: '000000000000000000000001',
  title: 'نمونه بررسی برنامه تمرینی',
  goal: 'نمونه فنی برای بررسی چاپ فارسی؛ برنامه شخصی‌سازی‌شده نیست.',
  startDate: '2026-12-27',
  endDate: '2027-01-25',
  days: Array.from({ length: 3 }, (_, day) => ({
    id: `day${day}`,
    title: `جلسه ${day + 1} / تمرین نمونه`,
    date: null,
    isRest: false,
    note: 'به فرم صحیح اجرا و توضیحات مربی توجه کنید.',
    blocks:
      day === 1
        ? [
            { format: 'amrap', durationSec: 600 },
            { format: 'emom', durationSec: 600, intervalSec: 60 },
            { format: 'tabata', rounds: 8, workSec: 20, restSec: 10 },
          ].map((format, index) => ({
            ...format,
            id: `wod-${index}`,
            title: 'بخش ترکیبی نمونه',
            note: 'نمونه فنی برای نمایش قالب؛ توصیه تمرینی نیست.',
            items: [
              {
                id: `wod-item-${index}`,
                exerciseId: null,
                nameSnapshot: 'حرکت نمونه کراس‌فیت',
                sets: 1,
                reps: '۲۰۰ متر',
                weight: 'مقیاس مربی',
                restSec: 0,
                tempo: '',
                note: 'توضیح حرکت نمونه',
                mediaIds: [],
              },
            ],
          }))
        : [],
    items: Array.from({ length: 6 }, (_, i) => ({
      id: `item${day}-${i}`,
      exerciseId: null,
      nameSnapshot: [
        'اسکوات با هالتر',
        'پرس سینه با دمبل',
        'زیربغل سیم‌کش',
        'پرس سرشانه',
        'جلو بازو',
        'پلانک',
      ][i],
      sets: 3,
      reps: '۱۰ تا ۱۲',
      restSec: 60,
      weight: 'طبق توان',
      tempo: '2–1–2',
      note: 'نمونه ردیف تمرین برای بررسی متن فارسی و صفحه‌بندی.',
      mediaIds: [],
    })),
  })),
});
await mkdir('output/pdf', { recursive: true });
await writeFile(
  'output/pdf/training-preview.pdf',
  await renderProgramPdf({
    snapshot,
    number: 1,
    studentName: 'شاگرد نمونه',
    coachName: 'ارسلان ظفر',
    publishedAt: '2026-12-27T09:00:00Z',
  }),
);
console.info('Created output/pdf/training-preview.pdf');
