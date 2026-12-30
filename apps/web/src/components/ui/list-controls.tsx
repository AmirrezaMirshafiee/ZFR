'use client';
import { useState } from 'react';
import {
  Search,
  SlidersHorizontal,
  RotateCcw,
  ArrowDownUp,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { fromJalaliInput } from '@zfr/shared';
import { setList, useAppDispatch, useAppSelector } from '@/store';
import type { QueryParams } from '@/store/data';
import { Button } from './button';
import { ValidatedForm } from './form';
import { Field, SelectField } from './field';

import { JalaliDateField } from './jalali-date-field';

export function useList(key: string, defaults: QueryParams = {}, initial?: QueryParams) {
  const dispatch = useAppDispatch();
  const base = { page: 1, q: '', sort: 'newest', ...defaults };
  const stored = useAppSelector((s) => s.lists[key]);
  const params: QueryParams = stored ?? { ...base, ...initial };
  const change = (next: QueryParams) => dispatch(setList({ key, params: next }));
  const filtered = Object.keys(params).some(
    (k) =>
      !['page', 'limit', 'sort'].includes(k) &&
      params[k] !== base[k as keyof typeof base] &&
      params[k] !== '' &&
      (params[k] !== 'all' || k === 'q' || k === 'muscle'),
  );
  return {
    key,
    params,
    filtered,
    apply: (values: QueryParams) => change({ ...base, ...values, page: 1 }),
    reset: () => change(base),
    go: (page: number) => change({ ...params, page }),
  };
}
type List = ReturnType<typeof useList>;
type Filter = {
  name: string;
  label: string;
  options?: Record<string, string>;
  placeholder?: string;
};
export const statusFilter: Filter = {
  name: 'status',
  label: 'وضعیت نسخه',
  options: { all: 'همه نسخه‌ها', published: 'منتشرشده', superseded: 'نسخه پیشین' },
};
export const pdfFilter: Filter = {
  name: 'pdf',
  label: 'وضعیت PDF',
  options: { all: 'همه وضعیت‌ها', ready: 'آماده', queued: 'در صف ساخت', failed: 'ناموفق' },
};
export function ListControls({
  list,
  busy,
  label,
  placeholder,
  filters = [],
  alphabetical = false,
  calendar = false,
  report = false,
  compact = false,
}: {
  list: List;
  busy: boolean;
  label: string;
  placeholder: string;
  filters?: Filter[];
  alphabetical?: boolean;
  calendar?: boolean;
  report?: boolean;
  compact?: boolean;
}) {
  const { params } = list;
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState('');
  const reset = () => {
    list.reset();
    setRevision((v) => v + 1);
    setError('');
  };
  return (
    <ValidatedForm
      aria-label={label}
      role="search"
      className={'list-controls' + (compact ? ' compact-controls' : '')}
      key={JSON.stringify(params) + revision}
      onSubmit={(e) => {
        const form = new FormData(e.currentTarget);
        const values: QueryParams = {};
        for (const [name, value] of form) values[name] = String(value).trim();
        if (calendar) {
          const from = fromJalaliInput(String(values.from)),
            to = fromJalaliInput(String(values.to));
          if (
            !from ||
            !to ||
            to < from ||
            Date.parse(to) - Date.parse(from) > (report ? 365 : 93) * 86400000
          ) {
            setError(
              report
                ? 'بازه‌ای معتبر تا ۳۶۶ روز انتخاب کنید.'
                : 'بازه معتبر تا ۹۳ روز انتخاب کنید.',
            );
            return;
          }
          values.from = from;
          values.to = to;
        }
        setError('');
        list.apply(values);
      }}
    >
      <Field
        label="جست‌وجو"
        name="q"
        type="search"
        defaultValue={params.q}
        icon={<Search size={18} />}
        maxLength={80}
        placeholder={placeholder}
        autoComplete="off"
        className="list-search"
      />
      {calendar && (
        <>
          <JalaliDateField
            name="from"
            label="از تاریخ"
            defaultValue={String(params.from)}
            required
          />
          <JalaliDateField name="to" label="تا تاریخ" defaultValue={String(params.to)} required />
        </>
      )}
      {filters.map((f) =>
        f.options ? (
          <SelectField
            key={f.name}
            label={f.label}
            name={f.name}
            defaultValue={params[f.name] ?? 'all'}
          >
            {Object.entries(f.options).map(([v, text]) => (
              <option key={v} value={v}>
                {text}
              </option>
            ))}
          </SelectField>
        ) : (
          <Field
            key={f.name}
            label={f.label}
            name={f.name}
            maxLength={80}
            defaultValue={params[f.name] ?? ''}
            placeholder={f.placeholder}
          />
        ),
      )}
      <SelectField
        label="مرتب‌سازی"
        name="sort"
        defaultValue={params.sort}
        icon={<ArrowDownUp size={16} />}
      >
        <option value="newest">{calendar && !report ? 'دیرترین جلسه' : 'جدیدترین'}</option>
        <option value="oldest">{calendar && !report ? 'نزدیک‌ترین جلسه' : 'قدیمی‌ترین'}</option>
        {alphabetical && <option value="name">الفبایی</option>}
      </SelectField>
      <div className="filter-actions">
        <Button type="submit" loading={busy}>
          {!busy && <SlidersHorizontal size={17} />}اعمال فیلتر
        </Button>
        <Button
          variant="secondary"
          size="icon"
          aria-label="پاک کردن فیلترها"
          title="پاک کردن فیلترها"
          onClick={reset}
        >
          <RotateCcw size={18} />
        </Button>
      </div>
      {error && (
        <div className="form-error span-2" role="alert">
          {error}
        </div>
      )}
    </ValidatedForm>
  );
}
export function Pagination({
  list,
  data,
  busy,
}: {
  list: { go: (page: number) => void };
  data?: { page: number; pages: number; total: number };
  busy: boolean;
}) {
  if (!data || (data.pages <= 1 && data.page <= 1)) return null;
  const n = (v: number) => v.toLocaleString('fa-IR');
  return (
    <nav className="pagination" aria-label="صفحه‌بندی">
      <Button
        variant="secondary"
        size="small"
        disabled={busy || data.page <= 1}
        onClick={() => list.go(Math.max(1, Math.min(data.page - 1, data.pages)))}
      >
        <ChevronRight size={16} />
        قبل
      </Button>
      <span className="muted" aria-live="polite">
        صفحه {n(data.page)} از {n(Math.max(1, data.pages))} · {n(data.total)} مورد
      </span>
      <Button
        variant="secondary"
        size="small"
        disabled={busy || data.page >= data.pages}
        onClick={() => list.go(data.page + 1)}
      >
        بعد
        <ChevronLeft size={16} />
      </Button>
    </nav>
  );
}
