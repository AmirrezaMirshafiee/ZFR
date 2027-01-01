'use client';
import { useCallback, useMemo, useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, Play, Pause, Timer, Send, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import Link from 'next/link';
import {
  blockClock,
  formatPersianDate,
  clockText,
  hasResult,
  hasScore,
  latinDigits,
  sessionParts,
  setUnit,
  trainingItems,
  wodLabels,
  wodSummary,
  workoutProgressSchema,
  type Progress,
  type Score,
  type TrainingDay,
  type Workout,
  type WorkoutEdit,
} from '@zfr/shared';
import { useCommand } from '@/store/commands';
import { useAppDispatch } from '@/store';
import { panelApi } from '@/store/data';
import { Button } from '../ui/button';
import { Field, SelectField, TextAreaField } from '../ui/field';
import { Dialog } from '../ui/dialog';
import { ValidatedForm } from '../ui/form';
import { LoadState } from '../training/common';
import { num, setText, scoreText, WorkoutResult } from './workout-history';

type Props = {
  day: TrainingDay;
  csrfToken: string;
  lock: (locked: boolean) => void;
  guide: (item: TrainingDay['items'][number], i: number) => ReactNode;
};
export function Execution({
  versionId,
  children,
  ...props
}: Props & { versionId: string; children: ReactNode }) {
  const key = { versionId, dayId: props.day.id };
  const query = panelApi.useCurrentWorkoutQuery(key, {
    refetchOnFocus: true,
    pollingInterval: 30000,
    skipPollingIfUnfocused: true,
    refetchOnReconnect: false,
  });
  const api = useCommand(),
    dispatch = useAppDispatch();
  const [starting, start] = useState(false);
  const data = query.currentData;
  const lockSession = props.lock;
  async function begin() {
    start(true);
    props.lock(true);
    try {
      const open = await api<Workout>('/me/workouts', {
        method: 'POST',
        csrfToken: props.csrfToken,
        body: key,
      });
      dispatch(
        panelApi.util.updateQueryData('currentWorkout', key, (v) => {
          v.open = open;
        }),
      );
    } catch (e) {
      toast.error((e as Error).message);
      props.lock(false);
    } finally {
      start(false);
    }
  }
  useEffect(() => {
    if (data?.resumeDate) lockSession(false);
  }, [data?.resumeDate, lockSession]);
  if (!data)
    return (
      <>
        <LoadState error={query.error?.message ?? ''} reload={query.refetch} />
        {children}
      </>
    );
  if (data.available && data.open)
    return (
      <Runner
        key={data.open.id}
        initial={data.open}
        previous={data.previous}
        {...props}
        finished={(log) => {
          props.lock(false);
          dispatch(
            panelApi.util.updateQueryData('currentWorkout', key, (v) => {
              v.open = null;
              v.previous = log;
            }),
          );
          dispatch(panelApi.util.invalidateTags(['Workouts']));
          toast.success('گزارش تمرین برای مربی ثبت شد.');
        }}
      />
    );
  return (
    <>
      <div className="run-start">
        {data.available ? (
          <Button variant="accent" onClick={begin} loading={starting}>
            <Play size={18} />
            شروع تمرین
          </Button>
        ) : (
          <p className="muted">
            {data.resumeDate
              ? 'عضویت فریز است. ثبت تمرین از ' +
                formatPersianDate(data.resumeDate) +
                ' امکان‌پذیر است.'
              : 'ثبت تمرین فقط در بازهٔ برنامه و با عضویت فعال امکان‌پذیر است.'}
          </p>
        )}
        <Link href="/student/account#workout-history" className="text-link">
          سوابق تمرین
        </Link>
      </div>
      {data.previous && (
        <div className="run-last">
          <small>آخرین عملکرد مرتبط</small>
          <WorkoutResult log={data.previous} />
        </div>
      )}
      {children}
    </>
  );
}

function Numeric({
  label,
  value,
  onChange,
  decimal = false,
  max,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  decimal?: boolean;
  max: number;
}) {
  const valid =
    !value || ((decimal ? /^\d{1,4}(\.\d{1,2})?$/ : /^\d+$/).test(value) && Number(value) <= max);
  return (
    <Field
      label={label}
      inputMode={decimal ? 'decimal' : 'numeric'}
      dir="ltr"
      maxLength={8}
      placeholder="—"
      value={value}
      error={!valid ? 'عدد معتبر تا ' + num(max) : undefined}
      onChange={(e) => onChange(latinDigits(e.target.value).replace('٫', '.'))}
    />
  );
}
function BlockResult({ score, change }: { score: Score; change: (patch: Partial<Score>) => void }) {
  return (
    <div className="run-scores">
      <SelectField
        label="نوع اجرا"
        value={score.mode}
        onChange={(e) => change({ mode: e.target.value as Score['mode'] })}
      >
        <option value="rx">RX</option>
        <option value="scaled">Scaled</option>
      </SelectField>
      <Numeric
        label="راند کامل"
        value={score.rounds}
        max={1000}
        onChange={(rounds) => change({ rounds })}
      />
      <Numeric
        label="تکرار اضافه"
        value={score.reps}
        max={100000}
        onChange={(reps) => change({ reps })}
      />
      <Numeric
        label="زمان (ثانیه)"
        value={score.seconds}
        max={86400}
        onChange={(seconds) => change({ seconds })}
      />
      <Numeric
        label="وزنه WOD (کیلو)"
        value={score.kg}
        max={2000}
        decimal
        onChange={(kg) => change({ kg })}
      />
    </div>
  );
}
function Runner({
  day,
  initial,
  previous,
  finished,
  csrfToken,
  lock,
  guide,
}: Props & { initial: Workout; previous: Workout | null; finished: (log: Workout) => void }) {
  const api = useCommand();
  const [log, setLog] = useState(initial),
    [draft, setDraft] = useState(initial.progress);
  const [clock, setClock] = useState(() => ({ ms: initial.elapsedMs, synced: Date.now() }));
  const [elapsed, tick] = useState(initial.elapsedMs);
  const [busy, setBusy] = useState<WorkoutEdit['action'] | null>(null),
    [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const writing = useRef(false);
  const dirty = draft !== log.progress;
  const valid = useMemo(() => workoutProgressSchema.safeParse(draft).success, [draft]);
  const editing = log.running && (!busy || busy === 'save');
  useEffect(() => {
    lock(log.running || !!busy);
    return () => lock(false);
  }, [log.running, busy, lock]);
  useEffect(() => {
    if (!log.running) return;
    let last = -1;
    const id = setInterval(() => {
      const ms = clock.ms + Math.max(0, Date.now() - clock.synced);
      if (Math.floor(ms / 1000) !== last) {
        last = Math.floor(ms / 1000);
        tick(ms);
      }
    }, 200);
    return () => clearInterval(id);
  }, [clock, log.running]);
  useEffect(() => {
    if (!dirty && !busy) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    const navigate = (e: MouseEvent) => {
      const link = (e.target as Element).closest('a[href]');
      if (
        link &&
        link.getAttribute('target') !== '_blank' &&
        !window.confirm('گزارش هنوز ذخیره نشده است. از صفحه خارج می‌شوید؟')
      ) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('beforeunload', warn);
    document.addEventListener('click', navigate, true);
    return () => {
      window.removeEventListener('beforeunload', warn);
      document.removeEventListener('click', navigate, true);
    };
  }, [dirty, busy]);
  const write = useCallback(
    async (action: WorkoutEdit['action']) => {
      if (writing.current || !valid) return;
      writing.current = true;
      setBusy(action);
      setError('');
      try {
        const result = await api<Workout>('/me/workouts/' + log.id, {
          method: 'PUT',
          csrfToken,
          body: { revision: log.revision, action, progress: draft },
        });
        if (action === 'finish') {
          finished(result);
          return;
        }
        setLog(result);
        setDraft((local) => (local === draft ? result.progress : local));
        setClock({ ms: result.elapsedMs, synced: Date.now() });
        tick(result.elapsedMs);
      } catch (e) {
        setError((e as Error).message);
        setConfirm(false);
      } finally {
        writing.current = false;
        setBusy(null);
      }
    },
    [log, draft, valid, api, csrfToken, finished],
  );
  useEffect(() => {
    if (!dirty || busy || error || !valid) return;
    const id = setTimeout(() => void write('save'), 550);
    return () => clearTimeout(id);
  }, [write, busy, dirty, error, valid]);
  const items = useMemo(() => trainingItems(day), [day]);
  const slots = draft.sets.flat(),
    done = slots.filter((s) => s.done).length;
  const active = draft.timer;
  const seconds = active ? Math.max(0, Math.floor((elapsed - active.startMs) / 1000)) : 0;
  const block = active?.kind === 'block' ? day.blocks[active.index] : undefined;
  const rest = active?.kind === 'rest' ? (items[active.index]?.restSec ?? 0) : 0;
  const timer = block
    ? blockClock(block, seconds)
    : {
        round: 0,
        phase: seconds >= rest ? 'پایان استراحت' : 'استراحت',
        seconds: Math.max(0, rest - seconds),
        finished: seconds >= rest,
      };
  function patch(values: Partial<Progress>) {
    setDraft((p) => ({ ...p, ...values }));
  }
  function stop(record: boolean) {
    if (record && active?.kind === 'block' && block) {
      const cap =
        block.format === 'amrap' || block.format === 'emom'
          ? block.durationSec
          : block.format === 'for_time'
            ? block.timeCapSec
            : block.format === 'tabata'
              ? block.rounds * (block.restSec + block.workSec)
              : null;
      patch({
        scores: draft.scores.map((s, i) =>
          i === active.index ? { ...s, seconds: String(Math.min(seconds, cap ?? 86400)) } : s,
        ),
        timer: null,
      });
    } else patch({ timer: null });
  }
  return (
    <div className="run">
      <div className="run-head">
        <div className="run-line">
          <div>
            <small>{log.running ? 'زمان تمرین' : 'تمرین متوقف است'}</small>
            <strong dir="ltr">{clockText(elapsed / 1000)}</strong>
          </div>
          <Button
            size="small"
            variant="accent"
            loading={busy === 'pause' || busy === 'resume'}
            disabled={!!busy || !valid}
            onClick={() => write(log.running ? 'pause' : 'resume')}
          >
            {log.running ? (
              <>
                <Pause size={16} />
                توقف موقت
              </>
            ) : (
              <>
                <Play size={16} />
                ادامه تمرین
              </>
            )}
          </Button>
        </div>
        <progress value={done} max={slots.length} aria-label="پیشرفت ست‌ها" />
        <div className="run-line">
          <span>
            {num(done)} از {num(slots.length)} ست
          </span>
          <small role="status">
            {!valid
              ? 'ورودی را اصلاح کنید'
              : error
                ? 'ذخیره نشد'
                : busy || dirty
                  ? 'در حال ذخیره…'
                  : 'ذخیره شد'}
          </small>
        </div>
        {active && (
          <div className="run-line run-timer">
            <span>
              {block?.title} {timer.phase} {timer.round ? ' · دور ' + num(timer.round) : ''}{' '}
              <bdi dir="ltr">{clockText(timer.seconds)}</bdi>
            </span>
            <div>
              {block && (
                <Button
                  size="small"
                  variant="accent"
                  disabled={!editing || !seconds}
                  onClick={() => stop(true)}
                >
                  ثبت زمان
                </Button>
              )}
              <Button
                variant="secondary"
                size="small"
                disabled={!editing}
                onClick={() => stop(false)}
              >
                بستن تایمر
              </Button>
            </div>
          </div>
        )}
        {error && (
          <div role="alert">
            {error}{' '}
            <Button
              size="small"
              variant="secondary"
              disabled={!!busy || !valid}
              onClick={() => (log.running ? write('save') : write('resume'))}
            >
              تلاش دوباره
            </Button>{' '}
            <Button size="small" variant="secondary" onClick={() => window.location.reload()}>
              بازخوانی
            </Button>
          </div>
        )}
      </div>
      {!log.running && (
        <p className="muted">اطلاعات ذخیره شد. برای ادامه، همین جلسه را باز کنید.</p>
      )}
      {sessionParts(day).map((part) => {
        const b = part.block,
          bi = b ? day.blocks.indexOf(b) : -1;
        const before =
          previous?.blocks.findIndex((x) => x.title === b?.title && x.format === b?.format) ?? -1;
        const lastScore = previous?.progress.scores[before];
        return (
          <section className="run-part" aria-label={part.title} key={part.key}>
            <div className="run-line">
              <h3>{b && part.title === wodLabels[b.format] ? 'بخش تمرین ترکیبی' : part.title}</h3>
              {b && <span className="badge blue">{wodLabels[b.format]}</span>}
            </div>
            {b && (
              <>
                <p>{wodSummary(b)}</p>
                {b.note && <p>{b.note}</p>}
                <Button
                  size="small"
                  variant="secondary"
                  disabled={!editing || (!!active && !timer.finished)}
                  onClick={() => patch({ timer: { kind: 'block', index: bi, startMs: elapsed } })}
                >
                  <Timer size={16} />
                  شروع تایمر WOD
                </Button>
              </>
            )}
            {part.items.map((item, k) => {
              const index = items.indexOf(item);
              const old =
                previous?.movements.findIndex((m) =>
                  item.exerciseId ? m.exerciseId === item.exerciseId : m.name === item.nameSnapshot,
                ) ?? -1;
              const prior = setText(
                previous?.progress.sets[old] ?? [],
                previous?.movements[old]?.unit,
              );
              return (
                <div className="run-exercise" key={item.id}>
                  {guide(item, k)}
                  {prior && <p className="run-prior">عملکرد قبلی · {prior}</p>}
                  <fieldset disabled={!editing} aria-label={item.nameSnapshot}>
                    {draft.sets[index]!.map((set, j) => {
                      const edit = (values: Partial<typeof set>) => {
                        const sets = draft.sets.slice();
                        sets[index] = sets[index]!.slice();
                        sets[index]![j] = { ...set, ...values };
                        patch({ sets });
                      };
                      return (
                        <div className={'run-set' + (set.done ? ' checked' : '')} key={j}>
                          <span>{num(j + 1)}</span>
                          <Numeric
                            label={setUnit(item.reps)}
                            max={10000}
                            value={set.reps}
                            onChange={(reps) => edit({ reps })}
                          />
                          <Numeric
                            label="وزنه (کیلو)"
                            max={2000}
                            decimal
                            value={set.kg}
                            onChange={(kg) => edit({ kg })}
                          />
                          <button
                            type="button"
                            aria-label={'انجام ست ' + num(j + 1) + ' ' + item.nameSnapshot}
                            aria-pressed={set.done}
                            onClick={() => edit({ done: !set.done })}
                          >
                            <Check size={19} />
                          </button>
                        </div>
                      );
                    })}
                  </fieldset>
                  {!!item.restSec && (
                    <Button
                      variant="ghost"
                      size="small"
                      disabled={!editing || (!!active && !timer.finished)}
                      onClick={() => patch({ timer: { kind: 'rest', index, startMs: elapsed } })}
                    >
                      <Timer size={16} />
                      استراحت {num(item.restSec)} ثانیه
                    </Button>
                  )}
                </div>
              );
            })}
            {b && (
              <fieldset disabled={!editing}>
                <legend>نتیجه WOD</legend>
                {lastScore && hasScore(lastScore) && (
                  <p className="run-prior">نتیجه قبلی · {scoreText(lastScore)}</p>
                )}
                <BlockResult
                  score={draft.scores[bi]!}
                  change={(values) =>
                    patch({
                      scores: draft.scores.map((v, i) => (i === bi ? { ...v, ...values } : v)),
                    })
                  }
                />
              </fieldset>
            )}
          </section>
        );
      })}
      <ValidatedForm className="run-feedback" onSubmit={() => setConfirm(true)}>
        <h3>گزارش پایان تمرین</h3>
        <SelectField
          name="effort"
          label="سختی تمرین از ۱۰"
          disabled={!editing}
          value={draft.effort ?? ''}
          onChange={(e) => patch({ effort: Number(e.target.value) || null })}
        >
          <option value="">انتخاب کنید (اختیاری)</option>
          {Array.from({ length: 10 }, (_, i) => (
            <option key={i} value={i + 1}>
              {num(i + 1)}
            </option>
          ))}
        </SelectField>
        <TextAreaField
          name="note"
          disabled={!editing}
          label="یادداشت برای مربی"
          value={draft.note}
          rows={3}
          maxLength={1500}
          onChange={(e) => patch({ note: e.target.value })}
        />
        {!hasResult(draft) && (
          <small>برای پایان، حداقل یک ست را تیک بزنید یا نتیجه WOD بنویسید.</small>
        )}
        <Button
          type="submit"
          variant="accent"
          disabled={!editing || !!busy || !valid || !hasResult(draft)}
        >
          <Send size={17} />
          پایان تمرین
        </Button>
      </ValidatedForm>
      <Dialog
        busy={!!busy}
        open={confirm}
        onOpenChange={(v) => {
          if (!busy) setConfirm(v);
        }}
        title="ارسال گزارش تمرین"
        description="بعد از ارسال، امکان ویرایش این گزارش وجود ندارد."
      >
        <p>
          {num(done)} از {num(slots.length)} ست و {num(draft.scores.filter(hasScore).length)} نتیجه
          WOD ثبت می‌شود. فقط ست‌های تیک‌خورده در عملکرد نمایش داده می‌شوند.
        </p>
        <div className="run-start">
          <Button
            variant="accent"
            disabled={!!busy}
            loading={busy === 'finish'}
            onClick={() => write('finish')}
          >
            ثبت و ارسال گزارش
          </Button>
          <Button disabled={!!busy} variant="secondary" onClick={() => setConfirm(false)}>
            <RotateCcw size={16} />
            بازگشت
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
