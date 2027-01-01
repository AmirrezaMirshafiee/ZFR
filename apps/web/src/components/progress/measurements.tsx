import { useState, type FormEvent } from 'react';
import { Pencil, Plus, MessageSquare, Trash2 } from 'lucide-react';
import {
  bodyMetrics,
  metricKeys,
  measurementSchema,
  parseMeasurement,
  tehranDate,
  formatPersianDate,
  fromJalaliInput,
  normalizeSearch,
  type Measurement,
} from '@zfr/shared';
import { Button } from '../ui/button';
import { Dialog } from '../ui/dialog';
import { Field, SelectField, TextAreaField } from '../ui/field';
import { ValidatedForm } from '../ui/form';
import { JalaliDateField } from '../ui/jalali-date-field';
import { EmptyState } from '../ui/states';
import { Trend, delta, fa, useSave, type Scope } from './shared';

type Action =
  { kind: 'new'; item?: undefined } | { kind: 'edit' | 'delete' | 'review'; item: Measurement };
const titles = {
  new: 'ثبت اندازه‌ها',
  edit: 'ویرایش اندازه‌ها',
  delete: 'حذف اندازه‌ها',
  review: 'بازخورد مربی',
};
function Editor({
  scope,
  action: { kind, item },
  close,
}: {
  scope: Scope;
  action: Action;
  close: () => void;
}) {
  const { save, busy, error, setError } = useSave(scope, close);
  const [filled, setFilled] = useState(!!item);
  const review = kind === 'review',
    remove = kind === 'delete';
  async function submit(e: FormEvent<HTMLFormElement>) {
    const form = new FormData(e.currentTarget);
    if (kind === 'delete')
      return save('/' + item.id, 'DELETE', { revision: item.revision }, 'اندازه‌ها حذف شدند.');
    if (kind === 'review')
      return save(
        '/' + item.id + '/feedback',
        'PUT',
        { revision: item.revision, feedback: form.get('feedback') },
        'بازخورد ثبت شد.',
      );
    const values: Measurement['values'] = {};
    try {
      for (const k of metricKeys) {
        const value = String(form.get(k) ?? '').trim();
        if (value) values[k] = parseMeasurement(value, k);
      }
      const data = measurementSchema.safeParse({
        date: fromJalaliInput(String(form.get('date'))),
        note: form.get('note'),
        values,
      });
      if (!data.success) return setError(data.error.issues[0]!.message);
      await save(
        item ? '/' + item.id : '',
        item ? 'PUT' : 'POST',
        item ? { ...data.data, revision: item.revision } : data.data,
        'اندازه‌ها ذخیره شدند.',
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'مقدار واردشده معتبر نیست.');
    }
  }
  return (
    <Dialog
      open
      title={titles[kind]}
      description={
        remove
          ? 'همه اندازه‌ها و بازخورد این تاریخ حذف می‌شوند. این کار قابل بازگشت نیست.'
          : review
            ? 'این متن برای شاگرد قابل مشاهده است.'
            : 'حداقل یک اندازه وارد کنید. اندازه‌ها و یادداشت برای مربی و شاگرد قابل مشاهده‌اند.'
      }
      busy={busy}
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <ValidatedForm
        className="pg-stack"
        onSubmit={submit}
        onInput={(e) => {
          setError('');
          if (!review && !remove) {
            const form = new FormData(e.currentTarget);
            setFilled(metricKeys.some((k) => String(form.get(k) ?? '').trim()));
          }
        }}
      >
        {review || remove ? (
          <strong>{item && formatPersianDate(item.date)}</strong>
        ) : (
          <>
            <JalaliDateField
              name="date"
              label="تاریخ اندازه‌گیری"
              defaultValue={item?.date ?? tehranDate()}
              maxDate={tehranDate()}
              required
            />
            <div className="pg-pair">
              {metricKeys.map((k) => (
                <Field
                  key={k}
                  name={k}
                  label={bodyMetrics[k].label + ' (' + bodyMetrics[k].unit + ')'}
                  inputMode="decimal"
                  dir="ltr"
                  maxLength={6}
                  defaultValue={item?.values[k]}
                />
              ))}
            </div>
            <TextAreaField
              name="note"
              label="یادداشت (اختیاری)"
              maxLength={800}
              rows={2}
              defaultValue={item?.note}
            />
            {item?.feedback && (
              <p className="form-error">ویرایش این ثبت، بازخورد قبلی را پاک می‌کند.</p>
            )}
          </>
        )}
        {review && (
          <TextAreaField
            name="feedback"
            label="متن بازخورد"
            maxLength={800}
            required
            rows={4}
            defaultValue={item?.feedback}
          />
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="pg-actions">
          <Button
            type="submit"
            variant={remove ? 'danger' : 'accent'}
            loading={busy}
            disabled={!filled}
          >
            {remove ? 'تأیید حذف' : review ? 'ذخیره بازخورد' : 'ذخیره اندازه‌ها'}
          </Button>
          <Button variant="secondary" disabled={busy} onClick={close}>
            انصراف
          </Button>
        </div>
      </ValidatedForm>
    </Dialog>
  );
}
function Comparison({ items }: { items: Measurement[] }) {
  const [from, setFrom] = useState(''),
    [to, setTo] = useState('');
  const a = items.find((r) => r.id === from) ?? items.at(-1)!;
  const b = items.find((r) => r.id === to && r.date > a.date) ?? items[0]!;
  const keys = metricKeys.filter((k) => a.values[k] != null || b.values[k] != null);
  return (
    <details className="pg-box pg-compare">
      <summary>مقایسه دو تاریخ</summary>
      <div className="pg-pair">
        <SelectField label="تاریخ اول" value={a.id} onChange={(e) => setFrom(e.target.value)}>
          {items.slice(1).map((r) => (
            <option key={r.id} value={r.id}>
              {formatPersianDate(r.date)}
            </option>
          ))}
        </SelectField>
        <SelectField label="تاریخ دوم" value={b.id} onChange={(e) => setTo(e.target.value)}>
          {items
            .filter((r) => r.date > a.date)
            .map((r) => (
              <option key={r.id} value={r.id}>
                {formatPersianDate(r.date)}
              </option>
            ))}
        </SelectField>
      </div>
      <table>
        <thead>
          <tr>
            <th>شاخص</th>
            <th>اول</th>
            <th>دوم</th>
            <th>تغییر</th>
          </tr>
        </thead>
        <tbody>
          {keys.map((k) => {
            const before = a.values[k],
              after = b.values[k];
            return (
              <tr key={k}>
                <th>
                  {bodyMetrics[k].label}
                  <small>{bodyMetrics[k].unit}</small>
                </th>
                <td>{before != null ? fa(before) : '—'}</td>
                <td>{after != null ? fa(after) : '—'}</td>
                <td dir="ltr">{before != null && after != null ? delta(after - before) : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </details>
  );
}
export function Measurements({ scope, items }: { scope: Scope; items: Measurement[] }) {
  const [action, setAction] = useState<Action | null>(null),
    [selection, setSelection] = useState(''),
    [term, setTerm] = useState(''),
    [order, setOrder] = useState('newest'),
    [limit, setLimit] = useState(5);
  const available = metricKeys.filter((k) => items.some((row) => row.values[k] != null));
  const metric = available.find((k) => k === selection) ?? available[0];
  const points = metric
    ? items
        .flatMap((r) =>
          r.values[metric] != null ? [{ date: r.date, value: r.values[metric] }] : [],
        )
        .reverse()
    : [];
  const rows = items.filter((r) =>
    normalizeSearch(
      [
        r.note,
        r.feedback,
        formatPersianDate(r.date),
        r.author === 'coach' ? 'مربی' : 'شاگرد',
        ...metricKeys.filter((k) => r.values[k] != null).map((k) => bodyMetrics[k].label),
      ].join(' '),
    ).includes(normalizeSearch(term)),
  );
  if (order === 'oldest') rows.reverse();
  return (
    <>
      <div className="pg-row">
        <h2>اندازه‌های بدن</h2>
        {!scope.archived && (
          <Button size="small" variant="accent" onClick={() => setAction({ kind: 'new' })}>
            <Plus size={16} />
            ثبت اندازه‌ها
          </Button>
        )}
      </div>
      {metric ? (
        <>
          <div className="pg-box pg-stack">
            <SelectField
              label="شاخص نمودار"
              value={metric}
              onChange={(e) => setSelection(e.target.value)}
            >
              {available.map((k) => (
                <option value={k} key={k}>
                  {bodyMetrics[k].label}
                </option>
              ))}
            </SelectField>
            <Trend points={points} {...bodyMetrics[metric]} />
          </div>
          {items.length > 1 && <Comparison key={items.map((r) => r.date).join()} items={items} />}
          <div className="pg-row">
            <h3>تاریخچه اندازه‌گیری</h3>
            <span className="muted">{fa(items.length)} ثبت</span>
          </div>
          <div className="pg-pair">
            <Field
              type="search"
              label="جستجو در تاریخچه"
              maxLength={90}
              value={term}
              onChange={(e) => {
                setTerm(e.target.value);
                setLimit(5);
              }}
            />
            <SelectField
              label="ترتیب ثبت‌ها"
              value={order}
              onChange={(e) => setOrder(e.target.value)}
            >
              <option value="newest">جدیدترین</option>
              <option value="oldest">قدیمی‌ترین</option>
            </SelectField>
          </div>
          {!rows.length && <p className="muted">موردی پیدا نشد.</p>}
          {rows.slice(0, limit).map((item) => (
            <article key={item.id} className="pg-box pg-stack">
              <div className="pg-row">
                <strong>{formatPersianDate(item.date)}</strong>
                <span className="muted">ثبت توسط {item.author === 'coach' ? 'مربی' : 'شاگرد'}</span>
              </div>
              <div className="pg-stats">
                {metricKeys
                  .filter((k) => item.values[k] != null)
                  .map((k) => (
                    <div key={k}>
                      <span>{bodyMetrics[k].label}</span>
                      <strong>
                        {fa(item.values[k]!)} <small>{bodyMetrics[k].unit}</small>
                      </strong>
                    </div>
                  ))}
              </div>
              {item.note && <p className="pg-note">{item.note}</p>}
              {item.feedback && (
                <div className="pg-feedback">
                  <strong>بازخورد مربی</strong>
                  <p className="pg-note">{item.feedback}</p>
                </div>
              )}
              {!scope.archived && (
                <div className="pg-actions">
                  {item.editable && (
                    <>
                      <Button
                        variant="secondary"
                        size="small"
                        onClick={() => setAction({ kind: 'edit', item })}
                      >
                        <Pencil size={14} />
                        ویرایش
                      </Button>
                      <Button
                        variant="ghost"
                        size="small"
                        onClick={() => setAction({ kind: 'delete', item })}
                      >
                        <Trash2 size={14} />
                        حذف
                      </Button>
                    </>
                  )}
                  {!scope.self && item.author === 'student' && (
                    <Button
                      variant="secondary"
                      size="small"
                      onClick={() => setAction({ kind: 'review', item })}
                    >
                      <MessageSquare size={14} />
                      {item.feedback ? 'ویرایش بازخورد' : 'ثبت بازخورد'}
                    </Button>
                  )}
                </div>
              )}
            </article>
          ))}
          {rows.length > limit && (
            <Button variant="secondary" onClick={() => setLimit(limit + 5)}>
              نمایش بیشتر
            </Button>
          )}
        </>
      ) : (
        <EmptyState title="هنوز اندازه‌ای ثبت نشده">
          برای مشاهده تغییرات، وزن یا اندازه‌های بدن را در تاریخ‌های مختلف ثبت کنید.
        </EmptyState>
      )}
      {action && <Editor scope={scope} action={action} close={() => setAction(null)} />}
    </>
  );
}
