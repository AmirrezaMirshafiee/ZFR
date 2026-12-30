'use client';
import { useState, useEffect, type ReactNode } from 'react';
import { toast } from 'sonner';
import {
  sessionParts,
  formatPersianDate,
  wodLabels,
  wodSummary,
  type ProgramInput,
} from '@zfr/shared';
import { panelApi, resource } from '@/store/data';
import { api } from '@/lib/api';
import { JalaliDateField } from '../ui/jalali-date-field';
import { Field, SelectField } from '../ui/field';

import { Button } from '../ui/button';
import { Skeleton, type LoadingShape } from '../ui/states';
export const messageOf = (e: unknown) =>
  e instanceof Error ? e.message : 'انجام نشد؛ دوباره تلاش کنید.';
export const stateLabel = (s: string) =>
  ({ draft: 'پیش‌نویس', ready: 'آماده انتشار', published: 'منتشرشده', superseded: 'نسخه پیشین' })[
    s
  ] || s;
export function useSearchTerm(value: string) {
  const [term, setTerm] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setTerm(value.trim()), 260);
    return () => clearTimeout(timer);
  }, [value]);
  return term;
}
export function LoadState({
  shape,
  error,
  reload,
  children,
}: {
  shape?: LoadingShape;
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
    children || <Skeleton shape={shape} />
  );
}
export function DateInput({
  name,
  label,
  value,
  onChange,
  required = true,
  minDate,
  maxDate,
}: {
  name: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  required?: boolean;
  minDate?: string;
  maxDate?: string;
}) {
  return (
    <JalaliDateField
      name={name}
      label={label}
      value={value || null}
      onChange={onChange}
      required={required}
      minDate={minDate}
      maxDate={maxDate}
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
    term = useSearchTerm(q),
    { data, error, reload } = resource(panelApi.useStudentsQuery({ q: term, limit: 100 }));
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
        disabled={q.trim() !== term || !data}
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
      {!data && <LoadState shape="detail" error={error} reload={reload} />}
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
            sessionParts(d).map(({ key, title, items, block: b }) =>
              b ? (
                <section className="wod-block" key={key}>
                  <h4>
                    {b.title !== wodLabels[b.format] && b.title + ' · '}
                    <span dir="ltr">{wodLabels[b.format]}</span>
                  </h4>
                  <p>{wodSummary(b)}</p>
                  <p>{b.note}</p>
                  <ol>
                    {b.items.map((i) => (
                      <li key={i.id}>
                        <b>{i.nameSnapshot}</b> — {i.reps} {i.weight && `· ${i.weight}`}{' '}
                        {i.note && `· ${i.note}`}
                        <MediaLinks ids={i.mediaIds} />
                      </li>
                    ))}
                  </ol>
                </section>
              ) : (
                <section key={key} className="session-stage">
                  <h4>{title}</h4>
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
                        {items.map((i) => (
                          <tr key={i.id}>
                            <td>
                              {i.nameSnapshot}
                              <MediaLinks ids={i.mediaIds} />
                            </td>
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
                </section>
              ),
            )
          )}
        </section>
      ))}
    </div>
  );
}
function MediaLinks({ ids }: { ids: string[] }) {
  return ids.length ? (
    <div className="form-actions">
      {ids.map((id, i) => (
        <FileLink key={id} id={id} label={`تصویر ${i + 1}`} />
      ))}
    </div>
  ) : null;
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
