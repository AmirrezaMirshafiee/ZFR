import { z } from 'zod';
import { normalizeSearch } from '@zfr/shared';

const term = z
  .string()
  .trim()
  .max(80)
  .refine((v) => !v.includes(String.fromCharCode(0)));
export const listQuery = z
  .object({
    q: term.default(''),
    sort: z.enum(['newest', 'oldest']).default('newest'),
    page: z.coerce.number().int().min(1).max(1000).default(1),
  })
  .strict();
export const byName = z.enum(['newest', 'oldest', 'name']).default('newest');
export function order(sort: string, title: string, date = 'createdAt'): Record<string, 1 | -1> {
  const direction = sort === 'oldest' ? 1 : -1;
  return sort === 'name' ? { [title]: 1, _id: 1 } : { [date]: direction, _id: direction };
}
// Only the fixed equivalents below may expand to a pattern. Treat user input literally.
export function literalSearch(value: string) {
  const escaped = normalizeSearch(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(
    escaped.replace(/[یک 0-9]/g, (c) => {
      if (c === 'ی') return '[یيى]';
      if (c === 'ک') return '[کك]';
      if (c === ' ') return '[\\s\u200c\u200d]';
      return '[' + c + '۰۱۲۳۴۵۶۷۸۹'[Number(c)] + '٠١٢٣٤٥٦٧٨٩'[Number(c)] + ']';
    }),
    'i',
  );
}
export function search(q: string, ...fields: string[]) {
  if (!q) return {};
  const expression = literalSearch(q);
  return { $or: fields.map((field) => ({ [field]: expression })) };
}
export function pageResult<T>(items: T[], total: number, page: number, limit = 30) {
  return { items, total, page, pages: Math.ceil(total / limit) };
}
