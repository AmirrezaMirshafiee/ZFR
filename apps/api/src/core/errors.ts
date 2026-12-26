import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';
import { MulterError } from 'multer';
export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
export const errorHandler: ErrorRequestHandler = (error, req, res, _next) => {
  if (error instanceof ZodError) {
    res.status(422).json({
      error: {
        code: 'VALIDATION',
        message: 'اطلاعات واردشده را بررسی کنید.',
        fields: error.flatten().fieldErrors,
      },
    });
    return;
  }
  if (error instanceof AppError) {
    res.status(error.status).json({ error: { code: error.code, message: error.message } });
    return;
  }
  if (error instanceof MulterError) {
    res.status(422).json({
      error: { code: 'VALIDATION', message: 'فایل معتبر با حجم حداکثر ۵ مگابایت انتخاب کنید.' },
    });
    return;
  }
  if (error?.type === 'entity.parse.failed') {
    res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'بدنه درخواست معتبر نیست.' } });
    return;
  }
  if (error?.type === 'entity.too.large') {
    res
      .status(413)
      .json({ error: { code: 'TOO_LARGE', message: 'حجم درخواست بیش از حد مجاز است.' } });
    return;
  }
  if (error?.code === 11000) {
    if (error.keyPattern?.mobile) {
      res.status(409).json({
        error: { code: 'DUPLICATE_MOBILE', message: 'این شماره موبایل قبلاً ثبت شده است.' },
      });
      return;
    }
    res.status(409).json({ error: { code: 'CONFLICT', message: 'این درخواست قبلاً ثبت شده است.' } });
    return;
  }
  // Avoid logging bodies, credentials, connection strings or provider responses.
  req.log.error({ errorType: error?.name, requestId: req.id }, 'Request failed');
  res.status(500).json({ error: { code: 'INTERNAL', message: 'خطایی رخ داد. دوباره تلاش کنید.' } });
};
