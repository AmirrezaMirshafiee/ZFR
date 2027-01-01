'use client';
import { useState, useRef, useEffect } from 'react';
import { DayPicker } from '@daypicker/persian';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  PlayCircle,
  Coffee,
  ArrowRight,
  Dumbbell,
} from 'lucide-react';
import {
  formatPersianDate,
  tehranDate,
  sessionParts,
  trainingItems,
  wodLabels,
  wodSummary,
  type TrainingDay,
  type ProgramVersion,
  type Guide,
} from '@zfr/shared';
import { panelApi, resource } from '@/store/data';
import { FileLink, LoadState } from '../training/common';
import { Skeleton } from '../ui/states';
import { Button } from '../ui/button';
import { Dialog } from '../ui/dialog';
import { Execution } from './execution';
import { SaveOffline } from './save-offline';

const n = (x: number) => x.toLocaleString('fa-IR');
type Item = TrainingDay['items'][number];
function ExerciseRow({ item, index, guide }: { item: Item; index: number; guide?: Guide }) {
  const facts = [
    ['ست', n(item.sets)],
    ['تکرار', item.reps],
    ['وزنه', item.weight],
    ['استراحت', n(item.restSec) + ' ثانیه'],
    ['تمپو', item.tempo],
  ];
  return (
    <Dialog
      title={item.nameSnapshot}
      description="جزئیات حرکت و راهنمای اجرا"
      trigger={
        <button type="button" className="exercise-step">
          <span>{n(index + 1)}</span>
          <div>
            <strong>{item.nameSnapshot}</strong>
            <small>
              {n(item.sets)} ست × {item.reps} {item.weight ? ' · ' + item.weight : ''}
            </small>
          </div>
          <ChevronLeft size={18} />
        </button>
      }
    >
      <div className="exercise-guide">
        <dl>
          {facts.map(
            ([key, value]) =>
              value && (
                <div key={key}>
                  <dt>{key}</dt>
                  <dd>{value}</dd>
                </div>
              ),
          )}
        </dl>
        {item.note && (
          <section>
            <h3>یادداشت مربی</h3>
            <p>{item.note}</p>
          </section>
        )}
        {guide && (
          <>
            {(guide.primaryMuscle || guide.equipment) && (
              <p className="muted">
                {[guide.primaryMuscle, guide.equipment].filter(Boolean).join(' · ')}
              </p>
            )}
            {guide.instructions && (
              <section>
                <h3>روش اجرا</h3>
                <p>{guide.instructions}</p>
              </section>
            )}
            {guide.mistakes && (
              <section>
                <h3>اشتباهات رایج</h3>
                <p>{guide.mistakes}</p>
              </section>
            )}
            {guide.videoUrl?.startsWith('https://') && (
              <Button asChild variant="accent">
                <a target="_blank" rel="noopener noreferrer" href={guide.videoUrl}>
                  <PlayCircle size={19} /> ویدئوی حرکت
                </a>
              </Button>
            )}
          </>
        )}
        {item.mediaIds.map((id, i) => (
          <FileLink id={id} key={id} label={'دریافت تصویر ' + n(i + 1)} />
        ))}
      </div>
    </Dialog>
  );
}

const asDate = (date: string) => new Date(date + 'T12:00:00+03:30');
function Sessions({
  version,
  today,
  csrfToken,
}: {
  version: ProgramVersion;
  today: string;
  csrfToken: string;
}) {
  const days = version.snapshot.days;
  const sessionId = useSearchParams().get('session');
  const choice = days.findIndex((d) => d.id === sessionId);
  function choose(i: number) {
    const target = days[i];
    if (!target) return;
    const url = new URL(window.location.href);
    url.searchParams.set('session', target.id);
    window.history.replaceState(null, '', url);
  }
  const [locked, lock] = useState(false);
  const [calendar, setCalendar] = useState(false);
  const dates = days.flatMap((day) => (day.date ? [day.date] : [])).sort();
  const match = days.findIndex((day) => day.date === today);
  const index = choice >= 0 ? choice : match >= 0 ? match : 0;
  const selected = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const button = selected.current;
    const row = button?.parentElement;
    if (button && row && row.scrollWidth > row.clientWidth) {
      const position = button.getBoundingClientRect();
      const bounds = row.getBoundingClientRect();
      if (position.left < bounds.left || position.right > bounds.right)
        row.scrollBy({
          left: position.left - bounds.left - (row.clientWidth - position.width) / 2,
        });
    }
  }, [index]);
  const day = days[index];
  if (!day) return <p className="muted">جلسه‌ای ثبت نشده است.</p>;
  const rows = (items: Item[]) =>
    items.map((item, i) => (
      <ExerciseRow
        key={item.id}
        item={item}
        index={i}
        guide={item.exerciseId ? version.guides?.[item.exerciseId] : undefined}
      />
    ));
  return (
    <>
      <section className="card session-picker">
        <div className="portal-between">
          <h2>جلسه‌های برنامه</h2>
          {!!dates.length && (
            <Dialog
              open={calendar}
              onOpenChange={setCalendar}
              title="تقویم جلسات"
              description="روزهای دارای جلسه یا استراحت قابل انتخاب هستند."
              trigger={
                <Button disabled={locked} variant="secondary" size="small">
                  <CalendarDays size={17} /> تقویم
                </Button>
              }
            >
              <DayPicker
                mode="single"
                dir="rtl"
                timeZone="Asia/Tehran"
                defaultMonth={asDate(day.date || dates[0]!)}
                startMonth={asDate(dates[0]!)}
                endMonth={asDate(dates.at(-1)!)}
                selected={day.date ? asDate(day.date) : undefined}
                disabled={(d) => !dates.includes(tehranDate(d))}
                onSelect={(d) => {
                  if (d) {
                    choose(days.findIndex((v) => v.date === tehranDate(d)));
                    setCalendar(false);
                  }
                }}
              />
            </Dialog>
          )}
        </div>
        <div className="session-days">
          {days.map((d, i) => (
            <button
              type="button"
              ref={index === i ? selected : null}
              key={d.id}
              disabled={locked}
              aria-pressed={i === index}
              onClick={() => choose(i)}
            >
              <strong>{d.date === today ? 'امروز' : 'جلسه ' + n(i + 1)}</strong>
              <small>
                {d.date
                  ? asDate(d.date).toLocaleDateString('fa-IR', {
                      day: 'numeric',
                      month: 'short',
                      timeZone: 'Asia/Tehran',
                    })
                  : d.isRest
                    ? 'استراحت'
                    : 'بدون تاریخ'}
              </small>
            </button>
          ))}
        </div>
      </section>
      <section className="card session-body">
        <div className="portal-between">
          <div>
            <p className="eyebrow">
              {day.date ? formatPersianDate(day.date) : 'جلسه ' + n(index + 1)}
            </p>
            <h2 aria-live="polite">{day.title}</h2>
          </div>
          <span className="badge blue">
            {day.isRest ? (
              <>
                <Coffee size={16} /> استراحت
              </>
            ) : (
              <>
                <Dumbbell size={16} /> {n(trainingItems(day).length)} حرکت
              </>
            )}
          </span>
        </div>
        {day.note && <p className="session-note">{day.note}</p>}
        {day.isRest ? (
          <p className="muted">امروز برای بازیابی و استراحت در نظر گرفته شده است.</p>
        ) : (
          <Execution
            key={day.id}
            versionId={version.id}
            day={day}
            csrfToken={csrfToken}
            lock={lock}
            guide={(item, i) => (
              <ExerciseRow
                item={item}
                index={i}
                guide={item.exerciseId ? version.guides?.[item.exerciseId] : undefined}
              />
            )}
          >
            {sessionParts(day).map(({ key, title, items, block }) => (
              <section
                key={key}
                className={block ? 'workout-block' : 'session-stage'}
                aria-label={title}
              >
                <h3>
                  {block && <b dir="ltr">{wodLabels[block.format]} </b>}
                  {(!block || title !== wodLabels[block.format]) && title}
                </h3>
                {block && <p>{wodSummary(block)}</p>}
                {block?.note && <p className="muted">{block.note}</p>}
                {rows(items)}
              </section>
            ))}
          </Execution>
        )}
        <div className="portal-between session-next">
          <Button
            variant="secondary"
            disabled={locked || !index}
            onClick={() => choose(index - 1)}
            size="small"
          >
            <ChevronRight size={16} /> قبلی
          </Button>
          <span>
            {n(index + 1)} از {n(days.length)}
          </span>
          <Button
            variant="secondary"
            disabled={locked || index >= days.length - 1}
            onClick={() => choose(index + 1)}
            size="small"
          >
            بعدی <ChevronLeft size={16} />
          </Button>
        </div>
      </section>
    </>
  );
}
export function StudentVersion({ id, csrfToken }: { id: string; csrfToken: string }) {
  const r = resource(panelApi.useMyVersionQuery(id, { refetchOnMountOrArgChange: true }));
  const dashboard = panelApi.useDashboardQuery(undefined, { refetchOnMountOrArgChange: true });
  const v = r.data;
  if (!v)
    return (
      <>
        <Link className="text-link" href="/student/programs">
          همه برنامه‌ها
        </Link>
        <LoadState error={r.error} reload={r.reload} />
      </>
    );
  const p = v.snapshot;
  return (
    <div className="workout-page">
      <div className="portal-between">
        <Link className="text-link" href="/student/programs">
          <ArrowRight size={18} /> همه برنامه‌ها
        </Link>
        {v.pdfFileId ? (
          <FileLink id={v.pdfFileId} label="دریافت PDF" />
        ) : (
          <Button size="small" variant="ghost" loading={r.loading} onClick={r.reload}>
            {v.pdfStatus === 'queued' ? 'در حال ساخت PDF' : 'PDF آماده نیست'} · تازه‌سازی
          </Button>
        )}
      </div>
      <header>
        <span className="eyebrow">
          نسخه {n(v.number)} · {v.coachName}
        </span>
        <h1>{p.title}</h1>
        <p className="muted">
          {formatPersianDate(p.startDate)} تا {formatPersianDate(p.endDate)}
        </p>
        {p.goal && <p>{p.goal}</p>}
      </header>
      <Sessions
        csrfToken={csrfToken}
        key={id}
        version={v}
        today={dashboard.currentData?.today ?? tehranDate()}
      />
      {dashboard.isLoading && <Skeleton shape="detail" />}
      {dashboard.currentData?.active?.id === id && !!p.days.length && <SaveOffline version={v} />}
    </div>
  );
}
