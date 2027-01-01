import { useState, type FormEvent } from 'react';
import { LockKeyhole, ImagePlus, Eye, Trash2 } from 'lucide-react';
import {
  photoAngles,
  formatPersianDate,
  tehranDate,
  fromJalaliInput,
  type ProgressPhoto,
  type PhotoAngle,
} from '@zfr/shared';
import { Button } from '../ui/button';
import { Dialog } from '../ui/dialog';
import { SelectField } from '../ui/field';
import { ValidatedForm } from '../ui/form';
import { JalaliDateField } from '../ui/jalali-date-field';
import { EmptyState, Skeleton } from '../ui/states';
import { useSave, type Scope } from './shared';

const angles = Object.keys(photoAngles) as PhotoAngle[];
type Action = { kind: 'upload' } | { kind: 'delete' | 'share'; photo: ProgressPhoto };
function PhotoDialog({
  scope,
  action,
  close,
}: {
  scope: Scope;
  action: Action;
  close: () => void;
}) {
  const { save, busy, error, setError } = useSave(scope, close);
  const [ready, setReady] = useState(false);
  const title =
    action.kind === 'upload'
      ? 'افزودن عکس'
      : action.kind === 'delete'
        ? 'حذف عکس'
        : action.photo.shared
          ? 'لغو دسترسی مربی'
          : 'اشتراک با مربی';
  const description =
    action.kind === 'upload'
      ? 'عکس JPG، PNG یا WebP تا ۵ مگابایت انتخاب کنید. برای هر زاویه یک عکس در روز قابل ثبت است.'
      : action.kind === 'delete'
        ? 'این عکس از پرونده حذف می‌شود و قابل بازگردانی نیست.'
        : action.photo.shared
          ? 'مربی دیگر نمی‌تواند این عکس را باز کند. نسخه‌ای که قبلاً ذخیره کرده است قابل پس گرفتن نیست.'
          : 'با تأیید شما مربی به این عکس دسترسی پیدا می‌کند. می‌توانید بعداً دسترسی را لغو کنید.';
  async function submit(e: FormEvent<HTMLFormElement>) {
    if (action.kind === 'upload') {
      const form = new FormData(e.currentTarget);
      const date = fromJalaliInput(String(form.get('date')));
      if (!date || date > tehranDate()) return setError('یک تاریخ معتبر تا امروز انتخاب کنید.');
      form.set('date', date);
      form.set('shared', String(form.has('shared')));
      return save('/photos', 'POST', form, 'عکس به پرونده اضافه شد.');
    }
    const { id, revision, shared } = action.photo;
    if (action.kind === 'delete')
      return save('/photos/' + id, 'DELETE', { revision }, 'عکس حذف شد.');
    return save(
      '/photos/' + id,
      'PUT',
      { revision, shared: !shared },
      shared ? 'دسترسی مربی لغو شد.' : 'عکس با مربی به اشتراک گذاشته شد.',
    );
  }
  return (
    <Dialog
      open
      title={title}
      description={description}
      busy={busy}
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <ValidatedForm className="pg-stack" onSubmit={submit}>
        {action.kind === 'upload' ? (
          <>
            <JalaliDateField
              name="date"
              label="تاریخ عکس"
              required
              defaultValue={tehranDate()}
              maxDate={tehranDate()}
            />
            <SelectField name="angle" label="زاویه عکس" required>
              {angles.map((a) => (
                <option key={a} value={a}>
                  {photoAngles[a]}
                </option>
              ))}
            </SelectField>
            <label className="pg-file">
              انتخاب تصویر
              <input
                name="file"
                type="file"
                required
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => {
                  const file = e.currentTarget.files?.[0];
                  const valid =
                    !!file &&
                    file.size > 0 &&
                    file.size <= 5 * 1024 * 1024 &&
                    ['image/jpeg', 'image/png', 'image/webp'].includes(file.type);
                  setReady(valid);
                  setError(file && !valid ? 'یک تصویر معتبر تا ۵ مگابایت انتخاب کنید.' : '');
                }}
              />
            </label>
            <label className="pg-consent">
              <input name="shared" type="checkbox" />
              مربی هم بتواند این عکس را ببیند.
            </label>
          </>
        ) : (
          <strong>
            {photoAngles[action.photo.angle]} · {formatPersianDate(action.photo.date)}
          </strong>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="pg-actions">
          <Button
            type="submit"
            loading={busy}
            disabled={action.kind === 'upload' && !ready}
            variant={action.kind === 'delete' ? 'danger' : 'accent'}
          >
            {action.kind === 'upload'
              ? 'ذخیره عکس'
              : action.kind === 'delete'
                ? 'تأیید حذف'
                : 'تأیید'}
          </Button>
          <Button variant="secondary" disabled={busy} onClick={close}>
            انصراف
          </Button>
        </div>
      </ValidatedForm>
    </Dialog>
  );
}
function PrivateImage({ src, alt }: { src: string; alt: string }) {
  const [state, setState] = useState('loading');
  return (
    <div className="pg-image">
      {state === 'loading' && <Skeleton shape="image" />}
      {state === 'error' ? (
        <Button variant="secondary" size="small" onClick={() => setState('loading')}>
          تلاش دوباره
        </Button>
      ) : (
        // Keep private photos out of the image optimizer and its shared cache.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          hidden={state !== 'ready'}
          src={src}
          alt={alt}
          onLoad={() => setState('ready')}
          onError={() => setState('error')}
        />
      )}
    </div>
  );
}

export function Photos({ scope, photos }: { scope: Scope; photos: ProgressPhoto[] }) {
  const [action, setAction] = useState<Action | null>(null),
    [angle, setAngle] = useState(''),
    [first, setFirst] = useState(''),
    [last, setLast] = useState('');
  const options = angles.filter((a) => photos.some((p) => p.angle === a));
  const selected = options.find((a) => a === angle) ?? options[0];
  const list = photos.filter((p) => p.angle === selected);
  const start = list.slice(1).find((p) => p.id === first) ?? list.at(-1);
  const end = start && (list.find((p) => p.date > start.date && p.id === last) ?? list[0]);
  return (
    <>
      <div className="pg-row">
        <h2>عکس‌های پیشرفت</h2>
        {scope.self && !scope.archived && (
          <Button size="small" variant="accent" onClick={() => setAction({ kind: 'upload' })}>
            <ImagePlus size={16} />
            افزودن عکس
          </Button>
        )}
      </div>
      <p className="muted">
        {scope.self
          ? 'عکس‌ها به‌صورت پیش‌فرض خصوصی‌اند. برای مقایسه، عکس‌های یک زاویه را با نور و فاصله مشابه بگیرید.'
          : 'فقط عکس‌هایی که شاگرد با شما به اشتراک گذاشته است اینجا دیده می‌شوند.'}
      </p>
      {start && end ? (
        <>
          <SelectField
            label="زاویه نمایش"
            value={selected}
            onChange={(e) => {
              setAngle(e.target.value);
              setFirst('');
              setLast('');
            }}
          >
            {options.map((a) => (
              <option key={a} value={a}>
                {photoAngles[a]}
              </option>
            ))}
          </SelectField>
          <div className={'pg-gallery ' + (list.length > 1 ? 'pg-pair' : '')}>
            {(list.length > 1 ? [start, end] : [end]).map((photo, i) => (
              <article key={photo.id} className="pg-box pg-stack">
                {list.length > 1 ? (
                  <SelectField
                    label={i ? 'عکس دوم' : 'عکس اول'}
                    value={photo.id}
                    onChange={(e) => (i ? setLast(e.target.value) : setFirst(e.target.value))}
                  >
                    {(i ? list.filter((p) => p.date > start.date) : list.slice(1)).map((p) => (
                      <option key={p.id} value={p.id}>
                        {formatPersianDate(p.date)}
                      </option>
                    ))}
                  </SelectField>
                ) : (
                  <strong>{formatPersianDate(photo.date)}</strong>
                )}
                <PrivateImage
                  src={'/api/v1' + scope.path + '/photos/' + photo.id}
                  alt={photoAngles[photo.angle] + '، ' + formatPersianDate(photo.date)}
                />
                {scope.self && (
                  <>
                    <span className="pg-access">
                      {photo.shared ? (
                        <>
                          <Eye size={15} />
                          مشترک با مربی
                        </>
                      ) : (
                        <>
                          <LockKeyhole size={15} />
                          فقط خودم
                        </>
                      )}
                    </span>
                    {!scope.archived && (
                      <div className="pg-actions">
                        <Button
                          size="small"
                          variant="secondary"
                          onClick={() => setAction({ kind: 'share', photo })}
                        >
                          {photo.shared ? 'لغو دسترسی مربی' : 'اشتراک با مربی'}
                        </Button>
                        <Button
                          size="small"
                          variant="ghost"
                          onClick={() => setAction({ kind: 'delete', photo })}
                        >
                          <Trash2 size={14} />
                          حذف عکس
                        </Button>
                      </div>
                    )}
                  </>
                )}
              </article>
            ))}
          </div>
        </>
      ) : (
        <EmptyState title="عکسی برای نمایش وجود ندارد">
          {scope.self
            ? 'اولین عکس را با انتخاب تاریخ و زاویه ثبت کنید.'
            : 'شاگرد هنوز عکسی با شما به اشتراک نگذاشته است.'}
        </EmptyState>
      )}
      {action && <PhotoDialog scope={scope} action={action} close={() => setAction(null)} />}
    </>
  );
}
