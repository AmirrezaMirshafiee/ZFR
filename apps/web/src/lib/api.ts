import type { ApiErrorBody } from '@zfr/shared';
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fields?: Record<string, string[]>,
  ) {
    super(message);
  }
}
export type RequestOptions = {
  method?: string;
  body?: unknown;
  csrfToken?: string;
  signal?: AbortSignal;
};
export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, {
      method: options.method ?? 'GET',
      credentials: 'same-origin',
      signal: options.signal
        ? AbortSignal.any([options.signal, AbortSignal.timeout(20000)])
        : AbortSignal.timeout(20000),
      cache: 'no-store',
      headers: {
        ...(options.body !== undefined && !(options.body instanceof FormData)
          ? { 'Content-Type': 'application/json' }
          : {}),
        ...(options.csrfToken ? { 'X-ZFR-CSRF': options.csrfToken } : {}),
      },
      body:
        options.body instanceof FormData
          ? options.body
          : options.body !== undefined
            ? JSON.stringify(options.body)
            : undefined,
    });
  } catch {
    throw new ApiError(0, 'NETWORK', 'ارتباط برقرار نشد. اینترنت خود را بررسی کنید.');
  }
  if (!response.ok) {
    if (response.status === 401 && !path.startsWith('/auth/') && typeof window !== 'undefined')
      window.dispatchEvent(new Event('zfr:expired'));
    const body = (await response.json().catch(() => null)) as ApiErrorBody | null;
    throw new ApiError(
      response.status,
      body?.error?.code ?? 'SERVER',
      body?.error?.message ?? 'سرور در دسترس نیست. دوباره تلاش کنید.',
      body?.error?.fields,
    );
  }
  return response.status === 204 ? (undefined as T) : response.json();
}
