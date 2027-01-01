'use client';
import { useId, useState } from 'react';
import { DayPicker } from '@daypicker/persian';
import { useFormContext } from 'react-hook-form';
import type { DropdownProps } from '@daypicker/react';
import { Choice } from './choice';
import { ChevronDown, CalendarDays } from 'lucide-react';
import { toJalaliInput, tehranDate, formatPersianDate, jalaliMonths } from '@zfr/shared';
import { Dialog } from './dialog';
import { Button } from './button';
import { useFieldBinding } from './form';
function CalendarChoice({ options, ...props }: DropdownProps) {
  return (
    <span className="select-wrap calendar-choice">
      <Choice {...props} className="select-input">
        {options?.map(({ value, label, disabled }) => (
          <option key={value} value={value} disabled={disabled}>
            {label}
          </option>
        ))}
      </Choice>
      <ChevronDown className="select-chevron" size={16} aria-hidden="true" />
    </span>
  );
}
const asDate = (date: string) => new Date(`${date}T12:00:00+03:30`);
export function JalaliDateField({
  defaultValue = null,
  value,
  onChange,
  name,
  label,
  required = false,
  minDate = '1900-01-01',
  maxDate,
}: {
  defaultValue?: string | null;
  value?: string | null;
  onChange?: (value: string) => void;
  name: string;
  label: string;
  required?: boolean;
  minDate?: string;
  maxDate?: string;
}) {
  const [local, setLocal] = useState(defaultValue),
    [open, setOpen] = useState(false);
  const date = value === undefined ? local : value,
    form = useFormContext(),
    id = useId();
  const { binding, validationError } = useFieldBinding({ name, required });
  const maximum = maxDate || (name === 'birthDate' ? tehranDate() : '2100-12-31');
  const preferred = date || tehranDate();
  const firstMonth = preferred < minDate ? minDate : preferred > maximum ? maximum : preferred;
  function choose(next: string) {
    setLocal(next || null);
    form?.setValue(name, toJalaliInput(next || null), { shouldValidate: true, shouldDirty: true });
    onChange?.(next);
    setOpen(false);
  }
  return (
    <div className="field calendar-field">
      <span id={`${id}-label`}>{label}</span>
      <input type="hidden" {...binding} name={name} value={toJalaliInput(date || null)} />
      <button
        type="button"
        className={`calendar-trigger ${validationError ? 'input-error' : ''}`}
        aria-labelledby={`${id}-label`}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-invalid={Boolean(validationError)}
        aria-describedby={validationError ? `${id}-error` : `${id}-value`}
        onClick={() => setOpen(true)}
      >
        <span id={`${id}-value`}>{date ? formatPersianDate(date) : 'انتخاب از تقویم شمسی'}</span>
        <CalendarDays size={20} aria-hidden="true" />
      </button>
      {validationError && (
        <span id={`${id}-error`} className="error-text" role="alert">
          {validationError}
        </span>
      )}
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={`انتخاب ${label}`}
        description="سال، ماه و روز را از تقویم شمسی انتخاب کنید."
      >
        <DayPicker
          mode="single"
          selected={date ? asDate(date) : undefined}
          defaultMonth={asDate(firstMonth)}
          onSelect={(selected) => {
            if (selected) choose(tehranDate(selected));
          }}
          captionLayout="dropdown"
          components={{ Dropdown: CalendarChoice }}
          navLayout="after"
          timeZone="Asia/Tehran"
          dir="rtl"
          startMonth={asDate(minDate)}
          endMonth={asDate(maximum)}
          disabled={[{ before: asDate(minDate) }, { after: asDate(maximum) }]}
          labels={{
            labelMonthDropdown: () => 'ماه',
            labelYearDropdown: () => 'سال',
            labelPrevious: () => 'ماه قبل',
            labelNext: () => 'ماه بعد',
            labelDayButton: (date) => {
              const [y, m, d] = toJalaliInput(tehranDate(date)).split('/').map(Number);
              return `${d} ${jalaliMonths[m! - 1]} ${y}`;
            },
          }}
        />
        {!required && (
          <Button variant="ghost" onClick={() => choose('')}>
            پاک‌کردن تاریخ
          </Button>
        )}
      </Dialog>
    </div>
  );
}
