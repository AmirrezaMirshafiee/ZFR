import { useId, useState } from 'react';
import { addDays, formatPersianDate, tehranDate } from '@zfr/shared';
import { toast } from 'sonner';
import { ApiError } from '@/lib/api';
import { useCommand } from '@/store/commands';
import { SelectField } from '../ui/field';

export type Scope = {
  path: string;
  self: boolean;
  archived: boolean;
  csrfToken: string;
  reload: () => void;
};
export const fa = (n: number) => n.toLocaleString('fa-IR', { maximumFractionDigits: 2 });
export const delta = (n: number) => (n > 0 ? '+' : '') + fa(n);
export function useSave({ path, csrfToken, reload }: Scope, close: () => void) {
  const command = useCommand();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function save(suffix: string, method: string, body: unknown, message: string) {
    setBusy(true);
    setError('');
    try {
      await command(path + suffix, { method, body, csrfToken });
      close();
      toast.success(message);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) reload();
      setError(e instanceof Error ? e.message : 'درخواست انجام نشد. دوباره تلاش کنید.');
    } finally {
      setBusy(false);
    }
  }
  return { save, busy, error, setError };
}
type Point = { date: string; value: number };
export function Trend({ points, label, unit }: { points: Point[]; label: string; unit: string }) {
  const [days, setDays] = useState(0);
  const start = days ? addDays(tehranDate(), 1 - days) : '';
  const shown = points.filter((p) => p.date >= start);
  const first = shown[0]!,
    last = shown.at(-1);
  const id = useId();
  const values = shown.map((p) => p.value);
  const low = Math.min(...values),
    high = Math.max(...values);
  const span = last ? Date.parse(last.date) - Date.parse(first.date) : 0;
  const line = shown.map((p, i) => {
    const x = span
      ? (Date.parse(p.date) - Date.parse(first.date)) / span
      : i / (shown.length - 1 || 1);
    const y = high > low ? (p.value - low) / (high - low) : 0.5;
    return { x: 12 + 576 * x, y: 136 - 120 * y, ...p };
  });
  return (
    <div className="pg-trend">
      <div className="pg-row">
        <div>
          <span className="muted">{label}</span>
          {last && (
            <p>
              <strong>{fa(last.value)}</strong> {unit}{' '}
              {shown.length > 1 && (
                <bdi className="pg-delta" dir="ltr">
                  {delta(last.value - first.value)}
                </bdi>
              )}
            </p>
          )}
        </div>
        <SelectField
          label="بازه نمودار"
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
        >
          <option value={0}>همه زمان‌ها</option>
          <option value={30}>۳۰ روز اخیر</option>
          <option value={90}>۹۰ روز اخیر</option>
        </SelectField>
      </div>
      {shown.length > 1 && last ? (
        <figure>
          <svg
            viewBox="0 0 600 154"
            role="img"
            aria-label={
              'نمودار ' + label + '، از ' + fa(first.value) + ' تا ' + fa(last.value) + ' ' + unit
            }
          >
            <defs>
              <linearGradient id={id} x2="0" y2="1">
                <stop stopColor="currentColor" stopOpacity=".23" />
                <stop offset="1" stopColor="currentColor" stopOpacity="0" />
              </linearGradient>
            </defs>
            {[16, 56, 96, 136].map((y) => (
              <path key={y} d={'M12 ' + y + 'h576'} stroke="var(--line)" strokeDasharray="5 6" />
            ))}
            <polygon
              fill={'url(#' + id + ')'}
              points={'12,150 ' + line.map((p) => p.x + ',' + p.y).join(' ') + ' 588,150'}
            />
            <polyline
              stroke="currentColor"
              strokeWidth="3"
              strokeLinejoin="round"
              fill="none"
              points={line.map((p) => p.x + ',' + p.y).join(' ')}
            />
            {line.map((p, i) => (
              <circle
                key={i}
                cx={p.x}
                cy={p.y}
                r={line.length > 45 ? 2 : 5}
                fill="var(--surface)"
                stroke="currentColor"
                strokeWidth="3"
              >
                <title>
                  {formatPersianDate(p.date)} — {fa(p.value)} {unit}
                </title>
              </circle>
            ))}
          </svg>
          <figcaption className="pg-row muted">
            <span>{formatPersianDate(first.date)}</span>
            <span>{formatPersianDate(last.date)}</span>
          </figcaption>
        </figure>
      ) : (
        <p className="muted">
          {last
            ? formatPersianDate(last.date) + ' · برای رسم نمودار یک ثبت دیگر لازم است.'
            : 'در این بازه داده‌ای برای نمایش نیست.'}
        </p>
      )}
    </div>
  );
}
