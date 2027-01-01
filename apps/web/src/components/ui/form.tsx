'use client';
import { useRef, type ComponentProps, type FormEvent } from 'react';
import {
  FormProvider,
  useForm,
  useFormContext,
  type UseFormRegisterReturn,
  type RegisterOptions,
} from 'react-hook-form';
import {
  mobileSchema,
  smsSenderSchema,
  latinDigits,
  fromJalaliInput,
  cardNumberSchema,
  parseToman,
} from '@zfr/shared';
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
  min?: number | string;
  max?: number | string;
  type?: string;
  step?: number | string;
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
      if (props.minLength && props.type !== 'password' && value.trim().length < props.minLength)
        return 'تعداد نویسه‌های واردشده کافی نیست.';
      if (props.type === 'number') {
        const n = Number(latinDigits(value));
        if (
          !Number.isFinite(n) ||
          (props.min !== undefined && n < Number(props.min)) ||
          (props.max !== undefined && n > Number(props.max))
        )
          return 'عدد خارج از محدوده مجاز است.';
        if (
          props.step !== 'any' &&
          (props.step === undefined || Number(props.step) === 1) &&
          !Number.isInteger(n)
        )
          return 'عدد صحیح وارد کنید.';
      }
      if (props.type === 'url') {
        try {
          if (new URL(value).protocol !== 'https:') return 'لینک باید HTTPS باشد.';
        } catch {
          return 'لینک معتبر وارد کنید.';
        }
      }
      if (name === 'cardNumber')
        return cardNumberSchema.safeParse(value).success || 'شماره کارت ۱۶ رقمی معتبر وارد کنید.';
      if (name === 'trackingNo')
        return (
          /^\d{3,32}$/.test(latinDigits(value).replace(/\s/g, '')) ||
          'کد پیگیری باید ۳ تا ۳۲ رقم باشد.'
        );
      if (name === 'cardLast4')
        return /^\d{4}$/.test(latinDigits(value)) || 'چهار رقم آخر کارت را وارد کنید.';
      if (['amount', 'discount', 'defaultFee'].includes(name)) {
        try {
          return parseToman(value) > 0 || name === 'discount' || 'مبلغ باید بیشتر از صفر باشد.';
        } catch {
          return 'مبلغ معتبر تا ۱۰۰ میلیون تومان وارد کنید.';
        }
      }
      if (name === 'smsSender')
        return (
          smsSenderSchema.safeParse(value).success || 'شماره خط ارسال را با ۴ تا ۲۰ رقم وارد کنید.'
        );
      if (name === 'mobile')
        return mobileSchema.safeParse(value).success || 'شماره موبایل معتبر وارد کنید.';
      if (name === 'code')
        return /^\d{4,8}$/.test(latinDigits(value)) || 'کد پیامکی ۴ تا ۸ رقم است.';
      if (name === 'confirmPassword')
        return value === form.getValues('newPassword') || 'تکرار رمز یکسان نیست.';
      if (
        name === 'birthDate' ||
        ['paidAt', 'start', 'end', 'startDate', 'endDate', 'from', 'to'].includes(name) ||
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
        const normalized = latinDigits(value.trim()).replace(/٫/g, '.');
        const numeric =
          name === 'fee'
            ? /^(?:[0-9]+|[0-9]{1,3}(?:[,٬][0-9]{3})+)$/
            : name === 'defaultDuration'
              ? /^[0-9]{1,2}$/
              : /^[0-9]+(?:[.][0-9]+)?$/;
        if (!numeric.test(normalized)) return 'قالب عدد معتبر نیست.';
        const n = Number(normalized.replace(/[,٬]/g, ''));
        if (['fee', 'defaultDuration'].includes(name) && !Number.isInteger(n))
          return 'عدد صحیح وارد کنید.';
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
