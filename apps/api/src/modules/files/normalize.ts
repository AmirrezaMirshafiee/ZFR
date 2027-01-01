import { execFile } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { fileTypeFromBuffer } from 'file-type';
import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';
import { AppError } from '../../core/errors.js';

const execute = promisify(execFile);
const invalid = (message: string) => new AppError(422, 'VALIDATION', message);
const maxBytes = 5 * 1024 * 1024;
const maxPages = 10;
let busy = 0;

export async function normalizeUpload(
  input: Buffer,
  kind: 'progress' | 'logo' | 'receipt' | 'media' | 'avatar',
) {
  if (!input.length || input.length > (kind === 'logo' ? 130 * 1024 : maxBytes))
    throw invalid('حجم فایل معتبر نیست.');
  if (busy >= 4)
    throw new AppError(
      503,
      'UPLOAD_BUSY',
      'پردازش فایل‌ها در جریان است. کمی بعد دوباره تلاش کنید.',
    );
  busy++;
  try {
    const detected = await fileTypeFromBuffer(input).catch(() => undefined);
    if (kind === 'receipt' && detected?.mime === 'application/pdf')
      return { data: await cleanReceipt(input), mime: 'application/pdf', ext: 'pdf' };
    if (!detected || !['image/png', 'image/jpeg', 'image/webp'].includes(detected.mime))
      throw invalid('تصویر معتبر JPG، PNG یا WebP انتخاب کنید. PDF فقط برای رسید مجاز است.');
    const logo = kind === 'logo';
    try {
      const img = sharp(input, { failOn: 'warning', limitInputPixels: logo ? 4000000 : 25000000 });
      const meta = await img.metadata();
      if (
        meta.format !== detected.ext.replace(/^jpg$/, 'jpeg') ||
        (meta.pages ?? 1) !== 1 ||
        meta.width > 16000 ||
        meta.height > 16000
      )
        throw new Error();
      const data = await img
        .rotate()
        .resize({
          width: logo ? 320 : 2400,
          height: logo ? 200 : 2400,
          fit: 'inside',
          withoutEnlargement: true,
        })
        .webp({ quality: 85 })
        .toBuffer();
      if (data.length > (logo ? 130 * 1024 : maxBytes)) throw new Error();
      return { data, mime: 'image/webp', ext: 'webp' };
    } catch {
      throw invalid('تصویر خراب، متحرک یا بیش از حد بزرگ است.');
    }
  } finally {
    busy--;
  }
}

// Only rendered pixels cross the storage boundary. Never serve a submitted PDF verbatim.
async function cleanReceipt(input: Buffer) {
  if (
    !/^%PDF-[12]\.\d/.test(input.subarray(0, 8).toString('ascii')) ||
    !input.subarray(-1024).toString('latin1').trimEnd().endsWith('%%EOF')
  )
    throw invalid('ساختار PDF رسید معتبر نیست.');
  const dir = await mkdtemp(join(tmpdir(), 'zfr-receipt-'));
  try {
    await writeFile(join(dir, 'receipt.pdf'), input, { mode: 0o600, flag: 'wx' });
    const run = (tool: string, options: string[]) =>
      execute(
        '/usr/bin/prlimit',
        [
          '--as=536870912',
          '--cpu=6',
          '--fsize=8388608',
          '--nofile=64',
          '--',
          '/usr/bin/' + tool,
          ...options,
        ],
        {
          cwd: dir,
          env: { LANG: 'C', HOME: dir, TMPDIR: dir, PATH: '/usr/bin:/bin' },
          maxBuffer: 65536,
          timeout: 8500,
          killSignal: 'SIGKILL',
        },
      );
    const { stdout } = await run('pdfinfo', ['receipt.pdf']);
    const count = Number(/^Pages:\s+(\d+)/m.exec(stdout)?.[1]);
    if (
      !Number.isInteger(count) ||
      count < 1 ||
      count > maxPages ||
      !/^Encrypted:\s+no\b/m.test(stdout)
    )
      throw invalid('رسید باید یک PDF بدون رمز و حداکثر ۱۰ صفحه‌ای باشد.');
    await run('pdftoppm', [
      '-f',
      '1',
      '-l',
      String(count),
      '-scale-to',
      '1800',
      '-jpeg',
      '-jpegopt',
      'quality=88',
      'receipt.pdf',
      'page',
    ]);
    const pages = (await readdir(dir))
      .filter((n) => /^page-\d+\.jpg$/.test(n))
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    if (pages.length !== count) throw invalid('تعداد صفحات رسید معتبر نیست.');
    const clean = await PDFDocument.create();
    let size = 0;
    for (const name of pages) {
      const image = await readFile(join(dir, name));
      size += image.length;
      if (size > maxBytes) throw invalid('حجم رسید پس از پردازش بیش از ۵ مگابایت است.');
      const jpg = await clean.embedJpg(image);
      const ratio = Math.min(595 / jpg.width, 842 / jpg.height);
      const dimensions = jpg.scale(ratio);
      clean
        .addPage([dimensions.width, dimensions.height])
        .drawImage(jpg, { x: 0, y: 0, ...dimensions });
    }
    const data = Buffer.from(await clean.save());
    if (data.length > maxBytes) throw invalid('حجم رسید پس از پردازش بیش از ۵ مگابایت است.');
    return data;
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (
      (error as NodeJS.ErrnoException).code === 'ENOENT' ||
      (error as { code?: number }).code === 127
    )
      throw new AppError(
        503,
        'PDF_UNAVAILABLE',
        'پردازش PDF در دسترس نیست. تصویر رسید را ارسال کنید.',
      );
    throw invalid('پردازش PDF ممکن نشد. یک فایل سالم یا تصویر رسید را انتخاب کنید.');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
