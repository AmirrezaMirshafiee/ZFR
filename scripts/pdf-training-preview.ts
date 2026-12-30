import { mkdir, writeFile } from 'node:fs/promises';
import { renderProgramPdf } from '../apps/api/src/modules/training/pdf';
import { exerciseCatalog } from '../apps/api/src/modules/training/catalog';
import { programSchema } from '@zfr/shared';
const catalog = exerciseCatalog();
const guides = Object.fromEntries(
  catalog.map((entry, i) => [String(i + 1).padStart(24, '0'), entry]),
);
function movement(name: string, id: string, reps: string) {
  const found = Object.entries(guides).find(([, e]) => e.nameFa === name);
  if (!found) throw Error('Missing sample exercise ' + name);
  return { id, exerciseId: found[0], nameSnapshot: name, sets: 1, reps, restSec: 0 };
}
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
    warmup: [movement('راه رفتن درجا', 'warm' + day, '۱ دقیقه')],
    cooldown: [movement('کشش پروانه داخل ران', 'cool' + day, '۲۰ ثانیه')],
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
      ...movement(
        [
          'اسکوات هالتر از پشت',
          'پرس سینه دمبل',
          'لت سیم‌کش دست باز',
          'پرس سرشانه دمبل نشسته',
          'جلو بازو هالتر',
          'پلانک ساعد',
        ][i]!,
        `item${day}-${i}`,
        '۱۰ تا ۱۲',
      ),
      sets: 3,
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
    guides,
    number: 1,
    studentName: 'شاگرد نمونه',
    coachName: 'ارسلان ظفر',
    publishedAt: '2026-12-27T09:00:00Z',
  }),
);
console.info('Created output/pdf/training-preview.pdf');
