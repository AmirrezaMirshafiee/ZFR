'use client';
import {
  clockText,
  hasScore,
  wodLabels,
  type Workout,
  type Progress,
  type Score,
} from '@zfr/shared';
import { panelApi, resource } from '@/store/data';
import { ListControls, Pagination, useList } from '../ui/list-controls';
import { LoadState } from '../training/common';
import { ClipboardCheck } from 'lucide-react';

export const num = (x: number | string) => Number(x).toLocaleString('fa-IR');
export function setText(sets: Progress['sets'][number], unit = 'تکرار') {
  return sets
    .filter((s) => s.done)
    .map(
      (s) =>
        [s.reps && num(s.reps) + ' ' + unit, s.kg && num(s.kg) + ' کیلو']
          .filter(Boolean)
          .join(' × ') || 'انجام شد',
    )
    .join(' / ');
}
export function scoreText(s: Score) {
  return [
    s.mode === 'rx' ? 'RX' : 'Scaled',
    s.rounds && num(s.rounds) + ' راند',
    s.reps && num(s.reps) + ' تکرار',
    s.kg && num(s.kg) + ' کیلو',
    s.seconds && clockText(Number(s.seconds)),
  ]
    .filter(Boolean)
    .join(' · ');
}
export function WorkoutResult({ log }: { log: Workout }) {
  const p = log.progress;
  return (
    <details className="run-report">
      <summary>
        <strong>{log.dayTitle}</strong> ·{' '}
        {new Date(log.finishedAt!).toLocaleString('fa-IR', {
          dateStyle: 'medium',
          timeStyle: 'short',
          timeZone: 'Asia/Tehran',
        })}
      </summary>
      <div>
        <p>
          {log.title} · <bdi dir="ltr">{clockText(log.elapsedMs / 1000)}</bdi> ·{' '}
          {num(p.sets.flat().filter((s) => s.done).length)} ست{' '}
          {p.effort ? ' · سختی ' + num(p.effort) + ' از ۱۰' : ''}
        </p>
        {log.movements.map((item, i) => {
          const text = setText(p.sets[i]!, item.unit);
          return (
            <p key={i}>
              <b>
                {item.stage} · {item.name}
              </b>{' '}
              — {text || 'ثبت نشد'}
            </p>
          );
        })}
        {log.blocks.map((block, i) => {
          const s = p.scores[i]!;
          return (
            <p key={i}>
              <b>
                {wodLabels[block.format]} · {block.title}
              </b>{' '}
              — {hasScore(s) ? scoreText(s) : 'ثبت نشد'}
            </p>
          );
        })}
        {p.note && <blockquote>{p.note}</blockquote>}
      </div>
    </details>
  );
}
export function WorkoutHistory({ studentId }: { studentId: string }) {
  const list = useList('workouts-' + studentId);
  const r = resource(panelApi.useWorkoutHistoryQuery({ studentId, params: list.params }));
  return (
    <section className="card run-history" id="workout-history">
      <h2>
        <ClipboardCheck size={19} />
        گزارش تمرین‌ها
      </h2>
      {(!!r.data?.total || list.filtered || Number(list.params.page) > 1) && (
        <ListControls
          list={list}
          busy={r.loading}
          label="جست‌وجوی تمرین"
          placeholder="برنامه، حرکت یا یادداشت"
          compact
        />
      )}
      {!r.data ? (
        <LoadState error={r.error} reload={r.reload} />
      ) : r.data.items.length ? (
        r.data.items.map((log) => <WorkoutResult log={log} key={log.id} />)
      ) : (
        <p className="muted">{list.filtered ? 'گزارشی پیدا نشد.' : 'هنوز تمرینی ثبت نشده است.'}</p>
      )}
      <Pagination data={r.data} busy={r.loading} list={list} />
    </section>
  );
}
