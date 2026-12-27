'use client';
import { useRef, type ComponentProps, type FormEvent } from 'react';
import {
  FormProvider,
  useForm,
  useFormContext,
  type UseFormRegisterReturn,
  type RegisterOptions,
} from 'react-hook-form';
import { mobileSchema, latinDigits, fromJalaliInput } from '@zfr/shared';
export function ValidatedForm({
  onSubmit,
  children,
  ...props
}: Omit<ComponentProps<'form'>, 'onSubmit'> & {
  onSubmit?: (e: FormEvent<HTMLFormElement>) => void | Promise<void>;
}) {
  const methods = useForm({ mode: 'onTouched', shouldUnregister: true }),
    locked = useRef(false);
  return (
    <FormProvider {...methods}>
      <form
        {...props}
        noValidate
        aria-busy={methods.formState.isSubmitting}
        onSubmit={async (e) => {
          e.preventDefault();
          if (locked.current) return;
          locked.current = true;
          const form = e.currentTarget,
            event = {
              ...e,
              currentTarget: form,
              preventDefault: () => e.preventDefault(),
            } as FormEvent<HTMLFormElement>;
          // Read controlled fields and calendar selections before asynchronous validation.
          for (const [key, value] of new FormData(form)) methods.setValue(key, value);
          try {
            await methods.handleSubmit(async () => {
              await onSubmit?.(event);
            })(e);
          } finally {
            locked.current = false;
          }
        }}
      >
        {children}
      </form>
    </FormProvider>
  );
}
export function useFieldBinding(props: {
  name?: string;
  required?: boolean;
  minLength?: number;
  maxLength?: number;
}): { binding: Partial<UseFormRegisterReturn>; validationError: string | undefined } {
  const form = useFormContext(),
    name = props.name;
  if (!form || !name) return { binding: {}, validationError: undefined };
  const rules: RegisterOptions = {
    required: props.required ? 'این فیلد الزامی است.' : false,
    ...(props.minLength
      ? {
          minLength: {
            value: props.minLength,
            message: `حداقل ${props.minLength} نویسه وارد کنید.`,
          },
        }
      : {}),
    ...(props.maxLength
      ? {
          maxLength: {
            value: props.maxLength,
            message: `حداکثر ${props.maxLength} نویسه مجاز است.`,
          },
        }
      : {}),
    validate: (v: unknown) => {
      const value = String(v ?? '');
      if (!value.trim()) return props.required ? 'این فیلد الزامی است.' : true;
      if (name === 'mobile')
        return mobileSchema.safeParse(value).success || 'شماره موبایل معتبر وارد کنید.';
      if (name === 'code')
        return /^\d{4,8}$/.test(latinDigits(value)) || 'کد پیامکی ۴ تا ۸ رقم است.';
      if (name === 'confirmPassword')
        return value === form.getValues('newPassword') || 'تکرار رمز یکسان نیست.';
      if (
        name === 'birthDate' ||
        ['start', 'end', 'startDate', 'endDate', 'from', 'to'].includes(name) ||
        name.startsWith('date-')
      ) {
        try {
          fromJalaliInput(value);
          return true;
        } catch {
          return 'تاریخ شمسی معتبر وارد کنید.';
        }
      }
      const limits: Record<string, [number, number]> = {
        heightCm: [50, 250],
        weightKg: [10, 400],
        defaultDuration: [1, 24],
        fee: [0, 1e8],
      };
      if (limits[name]) {
        const n = Number(latinDigits(value).replace(/[,٬]/g, ''));
        return (
          (Number.isFinite(n) && n >= limits[name]![0] && n <= limits[name]![1]) ||
          'مقدار عددی در محدوده مجاز وارد کنید.'
        );
      }
      return true;
    },
  };
  const error = form.formState.errors[name];
  return {
    binding: form.register(name, rules),
    validationError: typeof error?.message === 'string' ? error.message : undefined,
  };
}
