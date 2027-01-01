'use client';
import { useId, useState, type ComponentProps, type ReactNode } from 'react';
import { Eye, EyeOff, ChevronDown } from 'lucide-react';
import { useFieldBinding } from './form';
import { Choice } from './choice';
import { cn } from '@/lib/utils';
export function Field({
  label,
  hint,
  error,
  icon,
  className,
  type,
  ...props
}: ComponentProps<'input'> & { label: string; hint?: string; error?: string; icon?: ReactNode }) {
  const { binding, validationError } = useFieldBinding({ ...props, type });
  error = error || validationError;
  const id = useId(),
    [visible, setVisible] = useState(false);
  return (
    <div className={cn('field', className)}>
      <label htmlFor={id}>{label}</label>
      <div className={cn('input-wrap', error && 'input-error')}>
        {icon}
        <input
          id={id}
          type={type === 'password' && visible ? 'text' : type}
          aria-invalid={Boolean(error)}
          aria-describedby={hint || error ? `${id}-hint` : undefined}
          {...props}
          {...(type === 'number' && typeof props.value === 'number' && !Number.isFinite(props.value)
            ? { value: '' }
            : {})}
          {...binding}
          onChange={(event) => {
            void binding.onChange?.(event);
            props.onChange?.(event);
          }}
          onBlur={(event) => {
            void binding.onBlur?.(event);
            props.onBlur?.(event);
          }}
        />
        {type === 'password' && (
          <button
            className="eye-button"
            type="button"
            aria-label={visible ? 'پنهان کردن رمز' : 'نمایش رمز'}
            onClick={() => setVisible(!visible)}
          >
            {visible ? <EyeOff size={20} /> : <Eye size={20} />}
          </button>
        )}
      </div>
      {(hint || error) && (
        <span id={`${id}-hint`} className={cn('field-hint', error && 'error-text')}>
          {error || hint}
        </span>
      )}
    </div>
  );
}

export function SelectField({
  label,
  children,
  icon,
  ...props
}: ComponentProps<'select'> & { label: string; icon?: ReactNode }) {
  const id = useId();
  const { binding, validationError } = useFieldBinding(props);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className={'select-wrap' + (icon ? ' has-icon' : '')}>
        {icon}
        <Choice
          id={id}
          {...props}
          {...binding}
          className={cn('select-input', props.className)}
          onChange={(e) => {
            void binding.onChange?.(e);
            props.onChange?.(e);
          }}
          aria-invalid={Boolean(validationError)}
          aria-describedby={validationError ? id + '-error' : undefined}
        >
          {children}
        </Choice>
        <ChevronDown className="select-chevron" size={17} aria-hidden="true" />
      </div>
      {validationError && (
        <span id={id + '-error'} className="error-text" role="alert">
          {validationError}
        </span>
      )}
    </div>
  );
}
export function TextAreaField({ label, ...props }: ComponentProps<'textarea'> & { label: string }) {
  const id = useId();
  const { binding, validationError } = useFieldBinding(props);
  return (
    <div className="field span-2">
      <label htmlFor={id}>{label}</label>
      <textarea
        id={id}
        {...props}
        {...binding}
        className={cn('select-input', props.className)}
        onChange={(e) => {
          void binding.onChange?.(e);
          props.onChange?.(e);
        }}
        aria-invalid={Boolean(validationError)}
        aria-describedby={validationError ? id + '-error' : undefined}
      />
      {validationError && (
        <span id={id + '-error'} className="error-text" role="alert">
          {validationError}
        </span>
      )}
    </div>
  );
}
