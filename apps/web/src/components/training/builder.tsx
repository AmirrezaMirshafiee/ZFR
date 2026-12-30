'use client';
import { useCommand } from '@/store/commands';
import { useRouter } from 'next/navigation';
import { useState, useRef, useEffect, type ReactNode } from 'react';
import {
  DndContext,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  closestCenter,
} from '@dnd-kit/core';
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
  sortableKeyboardCoordinates,
  arrayMove,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  Flame,
  Dumbbell,
  Wind,
  Plus,
  GripVertical,
  ArrowUp,
  ArrowDown,
  Copy,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  programSchema,
  stageKeys,
  stageLabels,
  stageLimit,
  stageField,
  type Stage,
  trainingItems,
  cloneTrainingDays,
  canPublishDays,
  type Program,
  type ProgramInput,
  type ProgramVersion,
  type TrainingDay,
} from '@zfr/shared';
import { Button } from '../ui/button';
import { Field, SelectField } from '../ui/field';
import { ValidatedForm } from '../ui/form';
import { Dialog } from '../ui/dialog';
import {
  DateInput,
  ProgramPreview,
  useSearchTerm,
  LoadState,
  messageOf,
  stateLabel,
  FileLink,
} from './common';
import { emptyDay } from './programs';
import { panelApi, resource as queryResource } from '@/store/data';
import { ListControls, Pagination, useList, statusFilter, pdfFilter } from '../ui/list-controls';
import { WodEditor } from './wod-editor';
const bodyOf = (p: Program): ProgramInput =>
  programSchema.parse({
    studentId: p.studentId,
    title: p.title,
    goal: p.goal,
    startDate: p.startDate,
    endDate: p.endDate,
    days: p.days,
  });
export function ProgramBuilder({ id, csrfToken }: { id: string; csrfToken: string }) {
  const resource = queryResource(
    panelApi.useProgramQuery(id, { refetchOnFocus: false, refetchOnReconnect: false }),
  );
  return resource.data ? (
    <Builder key={id} initial={resource.data} csrfToken={csrfToken} />
  ) : (
    <LoadState error={resource.error} reload={resource.reload} />
  );
}
function SortableItem({
  id,
  children,
}: {
  id: string;
  children: (handle: ReactNode) => ReactNode;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
  });
  return (
    <div
      ref={setNodeRef}
      className={`training-item ${isDragging ? 'dragging' : ''}`}
      style={{ transform: CSS.Transform.toString(transform), transition }}
    >
      {children(
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="جابجایی حرکت"
          className="drag-handle"
          {...attributes}
          {...listeners}
        >
          <GripVertical size={18} />
        </Button>,
      )}
    </div>
  );
}
const stageIcons = { warmup: Flame, main: Dumbbell, cooldown: Wind };
function Builder({ initial, csrfToken }: { initial: Program; csrfToken: string }) {
  const api = useCommand();
  const router = useRouter();
  const [savedSignature, setSavedSignature] = useState(() => JSON.stringify(bodyOf(initial)));
  const [draft, setDraft] = useState<ProgramInput>(() => bodyOf(initial)),
    [state, setState] = useState(initial.state),
    [saving, setSaving] = useState(false),
    [error, setError] = useState(''),
    [action, setAction] = useState(''),
    [preview, setPreview] = useState(false),
    [tab, setTab] = useState<'builder' | 'history'>('builder'),
    [q, setQ] = useState(''),
    [stage, setStage] = useState<Stage>('main'),
    [page, setPage] = useState(1),
    [suggested, setSuggested] = useState(true),
    [selectedDay, setSelectedDay] = useState(initial.days[0]!.id),
    [historyPreview, setHistoryPreview] = useState<ProgramVersion | null>(null);
  const revision = useRef(initial.revision),
    inflight = useRef(false),
    alive = useRef(true);
  const term = useSearchTerm(q);
  const versions = useList('versions:' + initial.id);
  const destination = draft.days.find((d) => d.id === selectedDay && !d.isRest);
  const field = stageField[stage];
  const exercises = queryResource(
      panelApi.useExercisesQuery({ q: term, page, purpose: suggested ? stage : '' }),
    ),
    history = queryResource(
      panelApi.useVersionsQuery(
        { id: initial.id, params: versions.params },
        { skip: tab !== 'history' },
      ),
    );
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const signature = JSON.stringify(draft),
    dirty = signature !== savedSignature,
    valid = programSchema.safeParse(draft);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    if (!dirty || saving || error || action || !valid.success) return;
    const timer = setTimeout(() => {
      if (inflight.current) return;
      inflight.current = true;
      setSaving(true);
      void api<Program>(`/programs/${initial.id}`, {
        method: 'PATCH',
        csrfToken,
        body: { ...draft, revision: revision.current },
      })
        .then((p) => {
          revision.current = p.revision;
          if (alive.current) setSavedSignature(JSON.stringify(draft));
          if (alive.current) setState(p.state);
        })
        .catch((e) => {
          if (alive.current) setError(messageOf(e));
        })
        .finally(() => {
          inflight.current = false;
          if (alive.current) setSaving(false);
        });
    }, 900);
    return () => clearTimeout(timer);
  }, [api, draft, dirty, saving, error, action, csrfToken, initial.id, valid.success]);
  useEffect(() => {
    const unload = (e: BeforeUnloadEvent) => {
      if (dirty || saving) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    const click = (e: MouseEvent) => {
      const a = (e.target as Element).closest('a[href]');
      if (
        a &&
        (dirty || saving) &&
        !window.confirm('تغییرات هنوز ذخیره نشده‌اند. از صفحه خارج می‌شوید؟')
      ) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('beforeunload', unload);
    document.addEventListener('click', click, true);
    return () => {
      window.removeEventListener('beforeunload', unload);
      document.removeEventListener('click', click, true);
    };
  }, [dirty, saving]);
  function dayUpdate(id: string, patch: Partial<TrainingDay>) {
    setDraft((p) => ({ ...p, days: p.days.map((d) => (d.id === id ? { ...d, ...patch } : d)) }));
  }
  function chooseStage(next: Stage) {
    setStage(next);
    setPage(1);
    setSuggested(true);
    setQ('');
  }
  async function run(kind: string, fn: () => Promise<void>) {
    if (action || dirty || saving || inflight.current) return;
    setAction(kind);
    try {
      await fn();
    } catch (e) {
      toast.error(messageOf(e));
    } finally {
      setAction('');
    }
  }
  const controlsDisabled = Boolean(action) || saving || dirty || Boolean(error) || !valid.success;
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">برنامه‌ساز تیم ظفر</span>
          <h1>{draft.title}</h1>
          <p className="muted" role="status">
            {saving
              ? 'در حال ذخیره…'
              : error
                ? 'ذخیره انجام نشد'
                : dirty
                  ? 'تغییرات ذخیره نشده'
                  : 'همه تغییرات ذخیره شد'}{' '}
            · {stateLabel(state)}
          </p>
        </div>
        <div className="form-actions">
          <Button variant="secondary" onClick={() => setPreview(true)} disabled={!valid.success}>
            پیش‌نمایش
          </Button>
          <Button
            disabled={controlsDisabled || !canPublishDays(draft.days) || state === 'ready'}
            loading={action === 'ready'}
            onClick={() =>
              void run('ready', async () => {
                const p = await api<Program>(`/programs/${initial.id}/ready`, {
                  method: 'POST',
                  csrfToken,
                  body: { revision: revision.current },
                });
                revision.current = p.revision;
                setState(p.state);
                toast.success('برنامه آماده انتشار است.');
              })
            }
          >
            آماده انتشار
          </Button>
          <Button
            variant="accent"
            disabled={controlsDisabled || !canPublishDays(draft.days) || state !== 'ready'}
            loading={action === 'publish'}
            onClick={() =>
              void run('publish', async () => {
                const p = await api<{ program: Program }>(`/programs/${initial.id}/publish`, {
                  method: 'POST',
                  csrfToken,
                  body: { revision: revision.current },
                });
                revision.current = p.program.revision;
                setState(p.program.state);
                versions.reset();
                toast.success('نسخه تازه منتشر شد. PDF در صف ساخت است.');
              })
            }
          >
            انتشار نسخه
          </Button>
        </div>
      </div>
      {error && (
        <div role="alert" className="form-error">
          {error}
          <Button onClick={() => setError('')}>تلاش دوباره</Button>
          <Button variant="ghost" onClick={() => window.location.reload()}>
            بارگذاری نسخه سرور
          </Button>
        </div>
      )}
      {!valid.success && (
        <div className="form-error" role="alert">
          {valid.error.issues[0]?.code === 'custom'
            ? valid.error.issues[0].message
            : 'فیلدهای برنامه را بررسی کنید. مقدارها باید در بازه مجاز باشند.'}
        </div>
      )}
      <div className="profile-tabs">
        <Button variant={tab === 'builder' ? 'primary' : 'ghost'} onClick={() => setTab('builder')}>
          ویرایش برنامه
        </Button>
        <Button
          variant={tab === 'history' ? 'primary' : 'ghost'}
          onClick={() => {
            setTab('history');
          }}
        >
          تاریخچه نسخه‌ها
        </Button>
        <Button
          variant="ghost"
          disabled={controlsDisabled}
          loading={action === 'template'}
          onClick={() =>
            void run('template', async () => {
              await api('/templates', {
                method: 'POST',
                csrfToken,
                body: { title: draft.title, days: draft.days },
              });
              toast.success('الگو ذخیره شد.');
            })
          }
        >
          ذخیره الگو
        </Button>
        <Button
          variant="ghost"
          disabled={controlsDisabled}
          loading={action === 'copy'}
          onClick={() =>
            void run('copy', async () => {
              const copy = await api<Program>(`/programs/${initial.id}/copy`, {
                method: 'POST',
                csrfToken,
                body: { studentId: draft.studentId },
              });
              router.push(`/coach/programs/${copy.id}`);
            })
          }
        >
          کپی برنامه
        </Button>
      </div>
      {tab === 'history' ? (
        <section className="card">
          <h2>نسخه‌های ثابت برنامه</h2>
          <p className="muted">
            هر انتشار، نسخه و PDF مستقل دارد. دسترسی شاگرد طبق دوره عضویت فعال ثبت می‌شود.
          </p>
          <Button variant="ghost" loading={history.loading} onClick={history.reload}>
            تازه‌سازی وضعیت PDF
          </Button>
          <ListControls
            label="فیلتر تاریخچه"
            list={versions}
            busy={history.loading}
            placeholder="عنوان برنامه یا نام شاگرد…"
            compact
            filters={[statusFilter, pdfFilter]}
          />
          {!history.data ? (
            <LoadState error={history.error} reload={history.reload} />
          ) : history.data.items.length ? (
            history.data.items.map((v) => (
              <div className="version-row" key={v.id}>
                <div>
                  <b>نسخه {v.number}</b>
                  <p>
                    {v.studentName} · {stateLabel(v.status)}
                  </p>
                  <small>
                    {v.pdfStatus === 'queued'
                      ? 'PDF در صف ساخت'
                      : v.pdfStatus === 'ready'
                        ? 'PDF آماده است'
                        : 'ساخت PDF ناموفق بود'}
                  </small>
                </div>
                <div className="form-actions">
                  <Button variant="secondary" onClick={() => setHistoryPreview(v)}>
                    مشاهده نسخه
                  </Button>
                  {v.pdfFileId && <FileLink id={v.pdfFileId} label="دریافت PDF" />}
                  {v.pdfStatus === 'failed' && (
                    <Button
                      disabled={controlsDisabled}
                      loading={action === `pdf-${v.id}`}
                      onClick={() =>
                        void run(`pdf-${v.id}`, async () => {
                          await api(`/versions/${v.id}/pdf/retry`, { method: 'POST', csrfToken });
                        })
                      }
                    >
                      ساخت دوباره PDF
                    </Button>
                  )}
                </div>
              </div>
            ))
          ) : (
            <p>{versions.filtered ? 'نسخه‌ای پیدا نشد.' : 'هنوز نسخه‌ای منتشر نشده است.'}</p>
          )}
          <Pagination list={versions} data={history.data} busy={history.loading} />
        </section>
      ) : (
        <div className="builder-layout">
          <ValidatedForm className="builder-form" onSubmit={() => {}}>
            <fieldset disabled={Boolean(action)}>
              <section className="card">
                <div className="form-grid">
                  <Field
                    name="title"
                    label="عنوان برنامه"
                    value={draft.title}
                    required
                    minLength={2}
                    maxLength={150}
                    onChange={(e) => setDraft((p) => ({ ...p, title: e.target.value }))}
                  />
                  <Field
                    name="goal"
                    label="هدف"
                    value={draft.goal}
                    maxLength={1000}
                    onChange={(e) => setDraft((p) => ({ ...p, goal: e.target.value }))}
                  />
                  <DateInput
                    name="startDate"
                    label="شروع دوره"
                    value={draft.startDate}
                    onChange={(v) => setDraft((p) => ({ ...p, startDate: v }))}
                  />
                  <DateInput
                    name="endDate"
                    minDate={draft.startDate}
                    label="پایان دوره"
                    value={draft.endDate}
                    onChange={(v) => setDraft((p) => ({ ...p, endDate: v }))}
                  />
                </div>
              </section>
              {draft.days.map((d, index) => (
                <section
                  className={`card day-card ${selectedDay === d.id ? 'active-day' : ''}`}
                  key={d.id}
                  onFocus={() => setSelectedDay(d.id)}
                >
                  <div className="section-heading">
                    <h2>روز {index + 1}</h2>
                    <div className="form-actions">
                      <Button
                        type="button"
                        variant="ghost"
                        size="small"
                        disabled={draft.days.length >= 31}
                        onClick={() =>
                          setDraft((p) => ({
                            ...p,
                            days: [
                              ...p.days,
                              {
                                ...cloneTrainingDays([d], () => crypto.randomUUID())[0]!,
                                date: null,
                              },
                            ],
                          }))
                        }
                      >
                        <Copy size={16} />
                        کپی روز
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="small"
                        disabled={draft.days.length <= 1}
                        onClick={() => {
                          if (window.confirm('این روز و حرکت‌هایش حذف شود؟'))
                            setDraft((p) => ({ ...p, days: p.days.filter((x) => x.id !== d.id) }));
                        }}
                      >
                        حذف روز
                      </Button>
                    </div>
                  </div>
                  <div className="form-grid">
                    <Field
                      name={`day-${d.id}`}
                      label="نام روز"
                      value={d.title}
                      required
                      maxLength={120}
                      onChange={(e) => dayUpdate(d.id, { title: e.target.value })}
                    />
                    <DateInput
                      name={`date-${d.id}`}
                      label="تاریخ جلسه (اختیاری)"
                      required={false}
                      minDate={draft.startDate}
                      maxDate={draft.endDate >= draft.startDate ? draft.endDate : draft.startDate}
                      value={d.date || ''}
                      onChange={(v) => dayUpdate(d.id, { date: v || null })}
                    />
                    <Field
                      name={`note-${d.id}`}
                      label="توضیح روز"
                      value={d.note}
                      maxLength={2000}
                      onChange={(e) => dayUpdate(d.id, { note: e.target.value })}
                    />
                    <label className="check-field">
                      <input
                        type="checkbox"
                        checked={d.isRest}
                        onChange={(e) => {
                          if (
                            e.target.checked &&
                            (trainingItems(d).length || d.blocks.length) &&
                            !window.confirm('حرکت‌های این روز حذف و روز استراحت شود؟')
                          )
                            return;
                          dayUpdate(d.id, {
                            isRest: e.target.checked,
                            warmup: e.target.checked ? [] : d.warmup,
                            cooldown: e.target.checked ? [] : d.cooldown,
                            items: e.target.checked ? [] : d.items,
                            blocks: e.target.checked ? [] : d.blocks,
                          });
                        }}
                      />
                      روز استراحت
                    </label>
                  </div>
                  {!d.isRest && (
                    <>
                      {stageKeys.map((part) => {
                        const keyName = stageField[part],
                          items = d[keyName] ?? [],
                          Icon = stageIcons[part];
                        function move(from: number, to: number) {
                          if (from >= 0 && to >= 0)
                            dayUpdate(d.id, { [keyName]: arrayMove(items, from, to) });
                        }
                        return (
                          <section className="day-stage" key={part} aria-label={stageLabels[part]}>
                            <div className="stage-head">
                              <h3>
                                <Icon size={18} />
                                {stageLabels[part]}
                                <small>{items.length.toLocaleString('fa-IR')}</small>
                              </h3>
                              <Button
                                size="small"
                                variant={
                                  selectedDay === d.id && stage === part ? 'primary' : 'secondary'
                                }
                                disabled={items.length >= stageLimit[part]}
                                aria-label={'افزودن حرکت به ' + stageLabels[part]}
                                onClick={() => {
                                  setSelectedDay(d.id);
                                  chooseStage(part);
                                  document
                                    .getElementById('exercise-picker')
                                    ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                                }}
                              >
                                <Plus size={16} />
                                افزودن حرکت
                              </Button>
                            </div>
                            <DndContext
                              id={`day-${d.id}-${part}`}
                              sensors={sensors}
                              collisionDetection={closestCenter}
                              onDragEnd={({ active, over }) => {
                                if (over && active.id !== over.id)
                                  move(
                                    items.findIndex((i) => i.id === active.id),
                                    items.findIndex((i) => i.id === over.id),
                                  );
                              }}
                            >
                              <SortableContext
                                items={items.map((i) => i.id)}
                                strategy={verticalListSortingStrategy}
                              >
                                {items.map((item, itemIndex) => (
                                  <SortableItem key={item.id} id={item.id}>
                                    {(handle) => (
                                      <>
                                        <div className="item-heading">
                                          {handle}
                                          <b>{item.nameSnapshot}</b>
                                          <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon"
                                            aria-label="انتقال به بالا"
                                            disabled={itemIndex === 0}
                                            onClick={() => move(itemIndex, itemIndex - 1)}
                                          >
                                            <ArrowUp size={16} />
                                          </Button>
                                          <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon"
                                            aria-label="انتقال به پایین"
                                            disabled={itemIndex === items.length - 1}
                                            onClick={() => move(itemIndex, itemIndex + 1)}
                                          >
                                            <ArrowDown size={16} />
                                          </Button>
                                          <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon"
                                            aria-label="حذف حرکت"
                                            onClick={() =>
                                              dayUpdate(d.id, {
                                                [keyName]: items.filter((i) => i.id !== item.id),
                                              })
                                            }
                                          >
                                            <Trash2 size={16} />
                                          </Button>
                                        </div>
                                        <div className="item-fields">
                                          {(
                                            [
                                              'sets',
                                              'reps',
                                              'weight',
                                              'restSec',
                                              'tempo',
                                              'note',
                                            ] as const
                                          ).map((key) => (
                                            <Field
                                              key={key}
                                              name={`${item.id}-${key}`}
                                              label={
                                                {
                                                  sets: 'ست',
                                                  reps: part === 'main' ? 'تکرار' : 'تکرار یا مدت',
                                                  weight: 'وزنه',
                                                  restSec: 'استراحت (ثانیه)',
                                                  tempo: 'تمپو',
                                                  note: 'توضیح',
                                                }[key]
                                              }
                                              type={
                                                key === 'sets' || key === 'restSec'
                                                  ? 'number'
                                                  : 'text'
                                              }
                                              min={key === 'sets' ? 1 : 0}
                                              max={key === 'sets' ? 30 : 1800}
                                              maxLength={
                                                key === 'note' ? 1000 : key === 'tempo' ? 40 : 80
                                              }
                                              value={item[key]}
                                              required={['sets', 'reps', 'restSec'].includes(key)}
                                              onChange={(e) =>
                                                dayUpdate(d.id, {
                                                  [keyName]: items.map((i) =>
                                                    i.id === item.id
                                                      ? {
                                                          ...i,
                                                          [key]:
                                                            key === 'sets' || key === 'restSec'
                                                              ? e.target.valueAsNumber
                                                              : e.target.value,
                                                        }
                                                      : i,
                                                  ),
                                                })
                                              }
                                            />
                                          ))}
                                        </div>
                                      </>
                                    )}
                                  </SortableItem>
                                ))}
                              </SortableContext>
                            </DndContext>
                            {part === 'main' && (
                              <WodEditor
                                blocks={d.blocks}
                                onChange={(blocks) => dayUpdate(d.id, { blocks })}
                              />
                            )}
                          </section>
                        );
                      })}
                    </>
                  )}
                </section>
              ))}
              <Button
                type="button"
                variant="secondary"
                disabled={draft.days.length >= 31}
                onClick={() => {
                  const day = emptyDay();
                  setDraft((p) => ({ ...p, days: [...p.days, day] }));
                  setSelectedDay(day.id);
                }}
              >
                افزودن روز
              </Button>
            </fieldset>
          </ValidatedForm>
          <aside className="card exercise-picker" id="exercise-picker">
            <span className="eyebrow">بانک حرکات</span>
            <h2>{destination?.title || 'یک روز تمرین انتخاب کنید'}</h2>
            <SelectField
              label="افزودن به بخش"
              value={stage}
              onChange={(e) => chooseStage(e.target.value as Stage)}
            >
              {stageKeys.map((k) => (
                <option key={k} value={k}>
                  {stageLabels[k]}
                </option>
              ))}
            </SelectField>
            <Field
              label="جست‌وجو در بانک"
              placeholder="نام، عضله یا وسیله"
              value={q}
              maxLength={80}
              onChange={(e) => {
                setPage(1);
                setQ(e.target.value);
              }}
            />
            <label className="check-field">
              <input
                type="checkbox"
                checked={suggested}
                onChange={(e) => {
                  setPage(1);
                  setSuggested(e.target.checked);
                }}
              />
              فقط پیشنهادهای {stageLabels[stage]}
            </label>
            <Pagination
              list={{ go: setPage }}
              data={exercises.data}
              busy={exercises.loading || term !== q.trim()}
            />
            {!exercises.data ? (
              <LoadState error={exercises.error} reload={exercises.reload} />
            ) : exercises.data.items.length ? (
              exercises.data.items.map((ex) => (
                <button
                  type="button"
                  className="exercise-choice"
                  key={ex.id}
                  disabled={
                    Boolean(action) ||
                    term !== q.trim() ||
                    !destination ||
                    (destination[field]?.length ?? 0) >= stageLimit[stage]
                  }
                  onClick={() => {
                    if (!destination) return;
                    dayUpdate(destination.id, {
                      [field]: [
                        ...(destination[field] ?? []),
                        {
                          id: crypto.randomUUID(),
                          exerciseId: ex.id,
                          nameSnapshot: ex.nameFa,
                          sets: stage === 'main' ? 3 : 1,
                          reps:
                            stage === 'main' ? '12' : stage === 'warmup' ? '۳۰ ثانیه' : '۲۰ ثانیه',
                          weight: '',
                          restSec: stage === 'main' ? 60 : 0,
                          tempo: '',
                          note: '',
                          mediaIds: ex.mediaIds,
                        },
                      ],
                    });
                  }}
                >
                  <b>{ex.nameFa}</b>
                  <small>
                    {[ex.primaryMuscle, ex.equipment].filter(Boolean).join(' · ')} · افزودن +
                  </small>
                </button>
              ))
            ) : (
              <p>حرکتی پیدا نشد. جست‌وجو یا فیلتر پیشنهادها را تغییر دهید.</p>
            )}
          </aside>
        </div>
      )}
      <Dialog
        open={preview || Boolean(historyPreview)}
        onOpenChange={(v) => {
          if (!v) {
            setPreview(false);
            setHistoryPreview(null);
          }
        }}
        title={historyPreview ? `نسخه ${historyPreview.number}` : 'پیش‌نمایش برنامه'}
        description={
          historyPreview ? 'نسخه منتشرشده و ثابت' : 'پیش‌نویس؛ هنوز برای شاگرد منتشر نشده است.'
        }
      >
        <ProgramPreview program={historyPreview?.snapshot || draft} />
      </Dialog>
    </>
  );
}
