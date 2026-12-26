'use client';
import { useId, useState } from 'react';
import { CalendarDays, ChevronRight, ChevronLeft } from 'lucide-react';
import {
  fromJalaliInput,
  toJalaliInput,
  tehranDate,
  jalaliMonthGrid,
  jalaliMonths,
} from '@zfr/shared';
import { Field } from './field';
import { Button } from './button';
import { Dialog } from './dialog';

export function JalaliDateField({
  defaultValue,
  name,
  label,
}: {
  defaultValue: string | null;
  name: string;
  label: string;
}) {
  const [value, setValue] = useState(toJalaliInput(defaultValue)),
    [open, setOpen] = useState(false);
  const [year, setYear] = useState(1380),
    [month, setMonth] = useState(1);
  const id = useId(),
    today = tehranDate();
  const lastYear = Number(toJalaliInput(today).split('/')[0]),
    firstYear = 1278;
  const calendar = jalaliMonthGrid(year, month);
  function show() {
    let selected: string | null = null;
    try {
      selected = fromJalaliInput(value);
    } catch {
      /* Invalid manual text can be replaced using the calendar. */
    }
    const [y, m] = toJalaliInput(
      selected && selected >= '1900-01-01' && selected <= today ? selected : today,
    )
      .split('/')
      .map(Number);
    setYear(y!);
    setMonth(m!);
    setOpen(true);
  }
  function move(delta: number) {
    const index = year * 12 + month - 1 + delta;
    setYear(Math.floor(index / 12));
    setMonth((index % 12) + 1);
  }
  return (
    <div className="jalali-field">
      <Field
        label={label}
        name={name}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        placeholder="۱۳۸۰/۰۱/۱۵"
        hint="اختیاری؛ سال/ماه/روز یا انتخاب از تقویم"
        dir="ltr"
        maxLength={10}
      />
      <Button type="button" variant="ghost" size="small" onClick={show}>
        <CalendarDays size={16} />
        انتخاب از تقویم
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="انتخاب تاریخ تولد"
        description="سال، ماه و روز شمسی را انتخاب کنید."
      >
        <div className="calendar-controls">
          <div className="field">
            <label htmlFor={`${id}-year`}>سال</label>
            <select
              id={`${id}-year`}
              className="select-input"
              value={year}
              onChange={(event) => setYear(Number(event.target.value))}
            >
              {Array.from({ length: lastYear - firstYear + 1 }, (_, index) => lastYear - index).map(
                (y) => (
                  <option key={y} value={y}>
                    {new Intl.NumberFormat('fa-IR', { useGrouping: false }).format(y)}
                  </option>
                ),
              )}
            </select>
          </div>
          <div className="field">
            <label htmlFor={`${id}-month`}>ماه</label>
            <select
              id={`${id}-month`}
              className="select-input"
              value={month}
              onChange={(event) => setMonth(Number(event.target.value))}
            >
              {jalaliMonths.map((m, index) => (
                <option key={m} value={index + 1}>
                  {m}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="calendar-navigation">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="ماه قبل"
            disabled={year === firstYear && month === 1}
            onClick={() => move(-1)}
          >
            <ChevronRight size={18} />
          </Button>
          <b aria-live="polite">
            {jalaliMonths[month - 1]}{' '}
            {new Intl.NumberFormat('fa-IR', { useGrouping: false }).format(year)}
          </b>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="ماه بعد"
            disabled={year === lastYear && month === 12}
            onClick={() => move(1)}
          >
            <ChevronLeft size={18} />
          </Button>
        </div>
        <div className="calendar-grid" aria-label="روزهای ماه">
          {['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'].map((day) => (
            <span className="calendar-weekday" key={day}>
              {day}
            </span>
          ))}
          {Array.from({ length: calendar.offset }, (_, index) => (
            <span key={`empty-${index}`} />
          ))}
          {calendar.days.map(({ day, date }) => (
            <button
              type="button"
              key={date}
              aria-label={`${day} ${jalaliMonths[month - 1]} ${year}`}
              aria-pressed={toJalaliInput(date) === value}
              disabled={date < '1900-01-01' || date > today}
              onClick={() => {
                setValue(toJalaliInput(date));
                setOpen(false);
              }}
            >
              {new Intl.NumberFormat('fa-IR').format(day)}
            </button>
          ))}
        </div>
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            setValue('');
            setOpen(false);
          }}
        >
          پاک‌کردن تاریخ
        </Button>
      </Dialog>
    </div>
  );
}
