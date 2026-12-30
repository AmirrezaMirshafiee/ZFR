'use client';
import { useCommand } from '@/store/commands';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { PlayCircle } from 'lucide-react';
import { exerciseSchema, stageLabels, type Exercise } from '@zfr/shared';
import { Field, SelectField, TextAreaField } from '../ui/field';
import { Button } from '../ui/button';
import { ValidatedForm } from '../ui/form';

import { Dialog } from '../ui/dialog';
import { EmptyState } from '../ui/states';
import { panelApi, resource } from '@/store/data';
import { ListControls, Pagination, useList } from '../ui/list-controls';
import { LoadState, messageOf, FileLink } from './common';
export function ExerciseBank({ csrfToken }: { csrfToken: string }) {
  const [locked, setLocked] = useState(false);
  const [editing, setEditing] = useState<Exercise | null | undefined>(undefined);
  const list = useList('exercises', {
    sort: 'name',
    muscle: '',
    equipment: '',
    purpose: 'all',
    difficulty: 'all',
  });
  const { data, error, reload, loading } = resource(panelApi.useExercisesQuery(list.params));
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">کتابخانه تمرین</span>
          <h1>بانک حرکات</h1>
          <p className="muted">
            {data && data.total.toLocaleString('fa-IR') + ' حرکت · '}روش اجرا و رسانه‌های تیم ظفر
          </p>
        </div>
        <Button variant="accent" onClick={() => setEditing(null)}>
          حرکت تازه
        </Button>
      </div>
      <ListControls
        label="فیلتر حرکات"
        list={list}
        busy={loading}
        placeholder="نام حرکت یا وسیله…"
        alphabetical
        filters={[
          { name: 'purpose', label: 'بخش تمرین', options: { all: 'همه بخش‌ها', ...stageLabels } },
          { name: 'equipment', label: 'وسیله', placeholder: 'مثلاً دمبل' },
          { name: 'muscle', label: 'عضله هدف', placeholder: 'مثلاً سینه' },
          {
            name: 'difficulty',
            label: 'سطح',
            options: {
              all: 'همه سطوح',
              beginner: 'مبتدی',
              intermediate: 'متوسط',
              advanced: 'پیشرفته',
            },
          },
        ]}
      />
      {!data ? (
        <LoadState error={error} reload={reload} />
      ) : (
        <>
          <div className="exercise-grid">
            {data.items.map((ex) => (
              <article className="card exercise-card" key={ex.id}>
                <div className="section-heading">
                  <span className="badge blue">{ex.primaryMuscle}</span>
                  <small>{ex.equipment || 'بدون وسیله'}</small>
                </div>
                <div className="exercise-purpose">
                  {stageLabels[ex.purpose ?? 'main']} ·{' '}
                  {{ beginner: 'مبتدی', intermediate: 'متوسط', advanced: 'پیشرفته' }[ex.difficulty]}
                </div>
                <h2>{ex.nameFa}</h2>
                <p dir="ltr" className="muted">
                  {ex.nameEn}
                </p>
                <p className="exercise-description">
                  {ex.instructions || 'توضیح اجرا ثبت نشده است.'}
                </p>
                <div className="form-actions">
                  {ex.videoUrl?.startsWith('https://') && (
                    <Button asChild size="small" variant="accent">
                      <a
                        href={ex.videoUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={'ویدئوی ' + ex.nameFa}
                      >
                        <PlayCircle size={16} />
                        ویدئو
                      </a>
                    </Button>
                  )}
                  <Button size="small" variant="secondary" onClick={() => setEditing(ex)}>
                    مشاهده و ویرایش
                  </Button>
                </div>
              </article>
            ))}
          </div>
          {!data.items.length && (
            <EmptyState title="حرکتی پیدا نشد">
              {list.filtered
                ? 'فیلترها را تغییر دهید یا جست‌وجوی کوتاه‌تری وارد کنید.'
                : 'با ثبت حرکت تازه، کتابخانه تمرین را بسازید.'}
            </EmptyState>
          )}
          <Pagination list={list} data={data} busy={loading} />
        </>
      )}
      <Dialog
        open={editing !== undefined}
        busy={locked}
        onOpenChange={(open) => {
          if (!open && !locked) setEditing(undefined);
        }}
        title={editing ? 'ویرایش حرکت' : 'حرکت تازه'}
        description="ویرایش بانک، نسخه‌های منتشرشده را تغییر نمی‌دهد."
      >
        {editing !== undefined && (
          <ExerciseEditor
            setLocked={setLocked}
            key={editing?.id || 'new'}
            value={editing}
            csrfToken={csrfToken}
            done={(archived) => {
              setEditing(undefined);
              if (archived && data && data.items.length === 1 && data.page > 1)
                list.go(data.page - 1);
            }}
          />
        )}
      </Dialog>
    </>
  );
}
function ExerciseEditor({
  value,
  setLocked,
  csrfToken,
  done,
}: {
  value: Exercise | null;
  setLocked: (locked: boolean) => void;
  csrfToken: string;
  done: (archived?: boolean) => void;
}) {
  const api = useCommand();
  const [media, setMedia] = useState(value?.mediaIds || []),
    [busy, setBusy] = useState(false),
    [archiving, setArchiving] = useState(false),
    [uploading, setUploading] = useState(false),
    [error, setError] = useState('');
  async function submit(e: FormEvent<HTMLFormElement>) {
    const data = Object.fromEntries(new FormData(e.currentTarget));
    const parsed = exerciseSchema.safeParse({ ...data, mediaIds: media });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message || 'فرم معتبر نیست.');
      return;
    }
    setBusy(true);
    setLocked(true);
    setError('');
    try {
      await api(`/exercises${value ? `/${value.id}` : ''}`, {
        method: value ? 'PATCH' : 'POST',
        csrfToken,
        body: { ...parsed.data, ...(value ? { revision: value.revision } : {}) },
      });
      toast.success('حرکت ذخیره شد.');
      done();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
      setLocked(false);
    }
  }
  return (
    <ValidatedForm onSubmit={submit}>
      <fieldset disabled={busy || uploading || archiving}>
        <div className="form-grid">
          <Field
            name="nameFa"
            label="نام فارسی حرکت"
            defaultValue={value?.nameFa}
            required
            minLength={2}
            maxLength={120}
          />
          <Field name="nameEn" label="نام انگلیسی" defaultValue={value?.nameEn} maxLength={120} />
          <Field
            name="primaryMuscle"
            label="عضله هدف"
            defaultValue={value?.primaryMuscle}
            required
            maxLength={80}
          />
          <Field name="equipment" label="وسیله" defaultValue={value?.equipment} maxLength={120} />
          <SelectField name="purpose" label="بخش پیشنهادی" defaultValue={value?.purpose || 'main'}>
            {Object.entries(stageLabels).map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </SelectField>
          <SelectField name="difficulty" label="سطح" defaultValue={value?.difficulty || 'beginner'}>
            <option value="beginner">مبتدی</option>
            <option value="intermediate">متوسط</option>
            <option value="advanced">پیشرفته</option>
          </SelectField>
          <Field
            name="videoUrl"
            label="لینک ویدئو (HTTPS)"
            defaultValue={value?.videoUrl}
            type="url"
            maxLength={2000}
          />
          <TextAreaField
            name="instructions"
            label="روش اجرا"
            defaultValue={value?.instructions}
            maxLength={4000}
            rows={3}
          />
          <TextAreaField
            name="mistakes"
            label="اشتباهات رایج"
            defaultValue={value?.mistakes}
            maxLength={2000}
            rows={2}
          />
        </div>
        <div className="media-list">
          {media.map((id) => (
            <div key={id}>
              <FileLink id={id} label="مشاهده تصویر" />
              <Button
                type="button"
                variant="ghost"
                onClick={() => setMedia((m) => m.filter((x) => x !== id))}
              >
                حذف تصویر از حرکت
              </Button>
            </div>
          ))}
        </div>
        <label className="field">
          تصویر حرکت (حداکثر ۵ تصویر، هرکدام ۵ مگابایت)
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            disabled={busy || uploading || media.length >= 5}
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file || busy || uploading || media.length >= 5) return;
              if (!file.size || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
                setError('تصویر JPG، PNG یا WebP معتبر انتخاب کنید.');
                return;
              }
              if (file.size > 5 * 1024 * 1024) {
                setError('حجم تصویر بیش از ۵ مگابایت است.');
                return;
              }
              setError('');
              setUploading(true);
              setLocked(true);
              try {
                const body = new FormData();
                body.set('file', file);
                body.set('kind', 'media');
                const result = await api<{ id: string }>('/files', {
                  method: 'POST',
                  csrfToken,
                  body,
                });
                setMedia((m) => [...m, result.id]);
                toast.success('تصویر حرکت بارگذاری شد.');
              } catch (e) {
                setError(messageOf(e));
              } finally {
                setUploading(false);
                setLocked(false);
              }
            }}
          />
        </label>
        {error && (
          <div role="alert" className="form-error">
            {error}
          </div>
        )}
        <div className="form-actions">
          {uploading && <span role="status">در حال بارگذاری تصویر…</span>}
          <Button type="submit" variant="accent" loading={busy} disabled={uploading}>
            ذخیره حرکت
          </Button>
          {value && (
            <Button
              type="button"
              variant="danger"
              loading={archiving}
              onClick={async () => {
                if (!window.confirm('حرکت از بانک بایگانی شود؟ نسخه‌های قبلی حفظ می‌شوند.')) return;
                setArchiving(true);
                setLocked(true);
                try {
                  await api(`/exercises/${value.id}/archive`, {
                    method: 'POST',
                    csrfToken,
                    body: { revision: value.revision },
                  });
                  done(true);
                } catch (e) {
                  setError(messageOf(e));
                } finally {
                  setArchiving(false);
                  setLocked(false);
                }
              }}
            >
              بایگانی حرکت
            </Button>
          )}
        </div>
      </fieldset>
    </ValidatedForm>
  );
}
