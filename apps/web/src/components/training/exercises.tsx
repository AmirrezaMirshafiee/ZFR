'use client';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { exerciseSchema, type Exercise } from '@zfr/shared';
import { api } from '@/lib/api';
import { Field } from '../ui/field';
import { Button } from '../ui/button';
import { ValidatedForm } from '../ui/form';
import { SelectField, TextAreaField } from '../students/editor';
import { Dialog } from '../ui/dialog';
import { EmptyState } from '../ui/states';
import { useResource, LoadState, messageOf, FileLink } from './common';
export function ExerciseBank({ csrfToken }: { csrfToken: string }) {
  const [q, setQ] = useState(''),
    [muscle, setMuscle] = useState(''),
    [page, setPage] = useState(1),
    [editing, setEditing] = useState<Exercise | null | undefined>(undefined);
  const { data, error, reload, loading } = useResource<{
    items: Exercise[];
    pages: number;
    total: number;
  }>(`/exercises?q=${encodeURIComponent(q)}&muscle=${encodeURIComponent(muscle)}&page=${page}`);
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">کتابخانه تمرین</span>
          <h1>بانک حرکات</h1>
          <p className="muted">حرکت‌ها، روش اجرا و رسانه‌های تیم ظفر</p>
        </div>
        <Button variant="accent" onClick={() => setEditing(null)}>
          حرکت تازه
        </Button>
      </div>
      <ValidatedForm
        className="card training-filters"
        onSubmit={(e) => {
          const f = new FormData(e.currentTarget);
          setQ(String(f.get('q') || ''));
          setMuscle(String(f.get('muscle') || ''));
          setPage(1);
        }}
      >
        <Field label="جست‌وجوی حرکت" name="q" maxLength={80} />
        <Field label="عضله هدف" name="muscle" maxLength={80} />
        <Button type="submit" loading={loading}>
          جست‌وجو
        </Button>
      </ValidatedForm>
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
                <h2>{ex.nameFa}</h2>
                <p dir="ltr" className="muted">
                  {ex.nameEn}
                </p>
                <p className="exercise-description">
                  {ex.instructions || 'توضیح اجرا ثبت نشده است.'}
                </p>
                <div className="form-actions">
                  <Button variant="secondary" onClick={() => setEditing(ex)}>
                    مشاهده و ویرایش
                  </Button>
                </div>
              </article>
            ))}
          </div>
          {!data.items.length && (
            <EmptyState title="حرکتی پیدا نشد">
              با ثبت حرکت تازه، کتابخانه تمرین را بسازید.
            </EmptyState>
          )}
          <div className="pagination">
            <Button disabled={page <= 1} onClick={() => setPage((v) => v - 1)}>
              قبلی
            </Button>
            <span>
              صفحه {page} · {data.total} حرکت
            </span>
            <Button disabled={page >= data.pages} onClick={() => setPage((v) => v + 1)}>
              بعدی
            </Button>
          </div>
        </>
      )}
      <Dialog
        open={editing !== undefined}
        onOpenChange={(open) => {
          if (!open) setEditing(undefined);
        }}
        title={editing ? 'ویرایش حرکت' : 'حرکت تازه'}
        description="ویرایش بانک، نسخه‌های منتشرشده را تغییر نمی‌دهد."
      >
        {editing !== undefined && (
          <ExerciseEditor
            key={editing?.id || 'new'}
            value={editing}
            csrfToken={csrfToken}
            done={() => {
              setEditing(undefined);
              reload();
            }}
          />
        )}
      </Dialog>
    </>
  );
}
function ExerciseEditor({
  value,
  csrfToken,
  done,
}: {
  value: Exercise | null;
  csrfToken: string;
  done: () => void;
}) {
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
            disabled={uploading || media.length >= 5}
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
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
              } catch (e) {
                setError(messageOf(e));
              } finally {
                setUploading(false);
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
          <Button type="submit" variant="accent" loading={busy}>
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
                try {
                  await api(`/exercises/${value.id}/archive`, {
                    method: 'POST',
                    csrfToken,
                    body: { revision: value.revision },
                  });
                  done();
                } catch (e) {
                  setError(messageOf(e));
                } finally {
                  setArchiving(false);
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
