'use client';
import { useState, useEffect, type ReactNode } from 'react';
import { toast } from 'sonner';
import {
  fromJalaliInput,
  toJalaliInput,
  formatPersianDate,
  type ProgramInput,
  type StudentList,
} from '@zfr/shared';
import { api } from '@/lib/api';
import { Field } from '../ui/field';
import { SelectField } from '../students/editor';
import { Button } from '../ui/button';
import { Skeleton } from '../ui/states';
export const messageOf = (e: unknown) =>
  e instanceof Error ? e.message : 'انجام نشد؛ دوباره تلاش کنید.';
export const stateLabel = (s: string) =>
  ({ draft: 'پیش‌نویس', ready: 'آماده انتشار', published: 'منتشرشده', superseded: 'نسخه پیشین' })[
    s
  ] || s;
export function useResource<T>(path: string) {
  const [result, setResult] = useState<{ path: string; data: T } | null>(null),
    [error, setError] = useState(''),
    [revision, setRevision] = useState(0);
  useEffect(() => {
    let alive = true;
    void api<T>(path)
      .then((data) => {
        if (alive) {
          setResult({ path, data });
          setError('');
        }
      })
      .catch((e) => {
        if (alive) setError(messageOf(e));
      });
    return () => {
      alive = false;
    };
  }, [path, revision]);
  return {
    data: result?.path === path ? result.data : null,
    error,
    reload: () => setRevision((v) => v + 1),
  };
}
export function LoadState({
  error,
  reload,
  children,
}: {
  error: string;
  reload: () => void;
  children?: ReactNode;
}) {
  return error ? (
    <div className="form-error" role="alert">
      {error}
      <Button onClick={reload}>تلاش دوباره</Button>
    </div>
  ) : (
    children || <Skeleton />
  );
}
export function DateInput({
  name,
  label,
  value,
  onChange,
  required = true,
}: {
  name: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  required?: boolean;
}) {
  const [text, setText] = useState(() => {
      try {
        return toJalaliInput(value || null);
      } catch {
        return '';
      }
    }),
    [error, setError] = useState('');
  return (
    <Field
      label={label}
      name={name}
      dir="ltr"
      value={text}
      placeholder="۱۴۰۵/۱۰/۰۶"
      required={required}
      maxLength={10}
      error={error}
      hint="تاریخ شمسی: سال/ماه/روز"
      onChange={(e) => {
        setText(e.target.value);
        try {
          const next = fromJalaliInput(e.target.value);
          if (!next && required) throw Error();
          setError('');
          onChange(next || '');
        } catch {
          setError('تاریخ شمسی معتبر وارد کنید.');
          onChange('invalid');
        }
      }}
    />
  );
}
export function StudentPicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (id: string) => void;
}) {
  const [q, setQ] = useState(''),
    { data, error, reload } = useResource<StudentList>(
      `/students?q=${encodeURIComponent(q)}&limit=100`,
    );
  return (
    <div className="student-picker">
      <Field
        label="جست‌وجوی شاگرد"
        value={q}
        maxLength={80}
        onChange={(e) => {
          setQ(e.target.value);
          onChange('');
        }}
      />
      <SelectField
        label="شاگرد"
        className="select-input"
        name="studentId"
        required
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">انتخاب شاگرد…</option>
        {data?.items
          .filter((s) => s.status !== 'archived')
          .map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} — {s.mobile}
            </option>
          ))}
      </SelectField>
      {!data && <LoadState error={error} reload={reload} />}
    </div>
  );
}
export function ProgramPreview({ program }: { program: ProgramInput }) {
  return (
    <div className="program-preview">
      <h2>{program.title}</h2>
      <p className="muted">
        {formatPersianDate(program.startDate)} تا {formatPersianDate(program.endDate)}
      </p>
      <p>{program.goal}</p>
      {program.days.map((d) => (
        <section className="preview-day" key={d.id}>
          <h3>
            {d.title} {d.date && <small>· {formatPersianDate(d.date)}</small>}
          </h3>
          <p>{d.note}</p>
          {d.isRest ? (
            <p className="badge blue">روز استراحت</p>
          ) : (
            <div className="table-scroll">
              <table className="training-table">
                <thead>
                  <tr>
                    <th>حرکت</th>
                    <th>ست × تکرار</th>
                    <th>وزنه</th>
                    <th>استراحت</th>
                    <th>تمپو / توضیح</th>
                  </tr>
                </thead>
                <tbody>
                  {d.items.map((i) => (
                    <tr key={i.id}>
                      <td>{i.nameSnapshot}</td>
                      <td>
                        {i.sets} × {i.reps}
                      </td>
                      <td>{i.weight || '—'}</td>
                      <td>{i.restSec} ثانیه</td>
                      <td>
                        {i.tempo} {i.note}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ))}
    </div>
  );
}
export function FileLink({ id, label = 'دریافت فایل' }: { id: string; label?: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      size="small"
      variant="secondary"
      loading={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const { url } = await api<{ url: string }>(`/files/${id}/url`);
          window.location.assign(url);
        } catch (e) {
          toast.error(messageOf(e));
        } finally {
          setBusy(false);
        }
      }}
    >
      {label}
    </Button>
  );
}
