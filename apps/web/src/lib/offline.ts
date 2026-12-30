import {
  formatPersianDate,
  sessionParts,
  wodLabels,
  wodSummary,
  type TrainingDay,
  type ProgramVersion,
  type StudentDashboard,
} from '@zfr/shared';
import { api } from './api';

const key = 'zfr-workout-v1';
export function clearWorkout() {
  try {
    localStorage.removeItem(key);
  } catch {
    /* Storage may be disabled. */
  }
  window.dispatchEvent(new Event('zfr:workout'));
}
export function storedVersion() {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? 'null');
    return data?.until > Date.now() ? String(data.version) : '';
  } catch {
    return '';
  }
}
export function watchWorkout(change: () => void) {
  window.addEventListener('storage', change);
  window.addEventListener('zfr:workout', change);
  return () => {
    window.removeEventListener('storage', change);
    window.removeEventListener('zfr:workout', change);
  };
}
export async function saveWorkout(v: ProgramVersion) {
  if (!('serviceWorker' in navigator) || !navigator.onLine)
    throw new Error('برای ذخیره، ابتدا به اینترنت وصل شوید و از مرورگر سازگار استفاده کنید.');
  const sw = await navigator.serviceWorker.getRegistration();
  if (!sw?.active || !(await caches.match('/offline.html')))
    throw new Error('نسخه آفلاین آماده نیست. پس از چند لحظه صفحه را تازه‌سازی کنید.');
  const info = await api<StudentDashboard>('/me/dashboard');
  if (info.active?.id !== v.id || info.offlineUntil <= Date.now())
    throw new Error('برنامه فعال تغییر کرده است. صفحه را تازه‌سازی کنید.');
  // This is a separate, opt-in text copy. Keep sessions, guides, file URLs and the API response out of storage.
  const rows = (items: TrainingDay['items']) =>
    items.map((i) =>
      [
        i.nameSnapshot,
        i.sets.toLocaleString('fa-IR') + ' ست × ' + i.reps,
        i.weight,
        i.tempo && 'تمپو ' + i.tempo,
        'استراحت ' + i.restSec.toLocaleString('fa-IR') + ' ثانیه',
        i.note,
      ]
        .filter(Boolean)
        .join(' · '),
    );
  const days = v.snapshot.days.map((d) => ({
    title: d.title,
    date: d.date,
    caption: d.date ? formatPersianDate(d.date) : '',
    rest: d.isRest,
    note: d.note,
    lines: sessionParts(d).flatMap(({ title, items, block }) =>
      [
        ...(block
          ? [
              [
                wodLabels[block.format],
                title !== wodLabels[block.format] && title,
                wodSummary(block),
              ]
                .filter(Boolean)
                .join(' · '),
              block.note,
            ]
          : [title]),
        ...rows(items),
      ].filter(Boolean),
    ),
  }));
  localStorage.setItem(
    key,
    JSON.stringify({ version: v.id, until: info.offlineUntil, title: v.snapshot.title, days }),
  );
  window.dispatchEvent(new Event('zfr:workout'));
}
