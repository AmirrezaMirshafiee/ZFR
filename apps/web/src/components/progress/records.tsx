import { useState } from 'react';
import { formatPersianDate, normalizeSearch, type Performance } from '@zfr/shared';
import { Field, SelectField } from '../ui/field';
import { EmptyState } from '../ui/states';
import { fa, Trend } from './shared';

export function Records({ data }: { data: Performance }) {
  const [term, setTerm] = useState(''),
    [id, setId] = useState(''),
    [metric, setMetric] = useState('weight');
  const options = data.records.filter((r) =>
    normalizeSearch(r.name).includes(normalizeSearch(term)),
  );
  const record = options.find((r) => r.id === id) ?? options[0];
  const marks = (['weight', 'count', 'volume'] as const).filter((k) => record?.[k]);
  const key = marks.find((k) => k === metric) ?? marks[0];
  const labels = {
    weight: 'سنگین‌ترین وزنه',
    count: 'بیشترین مقدار در یک ست',
    volume: 'بیشترین حجم یک جلسه',
  };
  const units = { weight: 'کیلوگرم', volume: 'کیلوگرم', count: record?.unit ?? 'تکرار' };
  return (
    <div className="pg-stack">
      <div>
        <h2>رکوردهای شخصی</h2>
        <p className="muted">
          فقط ست‌های انجام‌شده در جلسات پایان‌یافته محاسبه می‌شوند. حجم برابر مجموع وزنه × تکرار
          است.
        </p>
      </div>
      <div className="pg-stats">
        {[
          ['جلسه', data.sessions],
          ['ست انجام‌شده', data.sets],
          ['حجم کل (کیلوگرم)', data.volume],
        ].map(([label, n]) => (
          <div key={label}>
            <span>{label}</span>
            <strong>{fa(Number(n))}</strong>
          </div>
        ))}
      </div>
      {data.records.length ? (
        <>
          <div className="pg-pair">
            <Field
              type="search"
              label="جستجوی حرکت"
              value={term}
              maxLength={100}
              onChange={(e) => setTerm(e.target.value)}
            />
            <SelectField
              label="حرکت"
              value={record?.id ?? ''}
              disabled={!record}
              onChange={(e) => setId(e.target.value)}
            >
              {options.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} · {r.unit}
                </option>
              ))}
            </SelectField>
          </div>
          {record && key ? (
            <div className="pg-box pg-stack">
              <div className="pg-stats">
                {marks.map((k) => (
                  <button
                    type="button"
                    key={k}
                    aria-pressed={key === k}
                    onClick={() => setMetric(k)}
                  >
                    <span>{labels[k]}</span>
                    <strong>
                      {fa(record[k]!.value)} <small>{units[k]}</small>
                    </strong>
                    <span>{formatPersianDate(record[k]!.date)}</span>
                  </button>
                ))}
              </div>
              <Trend
                points={record.history
                  .filter((h) => h[key] > 0)
                  .map((h) => ({ date: h.date, value: h[key] }))}
                label={labels[key]}
                unit={units[key]}
              />
            </div>
          ) : (
            <p className="muted">حرکتی با این نام پیدا نشد.</p>
          )}
        </>
      ) : (
        <EmptyState title="هنوز رکوردی ثبت نشده">
          برای مشاهده رکورد، مقدار ست یا وزنه را در تمرین ثبت و جلسه را تمام کنید.
        </EmptyState>
      )}
    </div>
  );
}
