const configured = process.env.SITE_URL || 'http://localhost:3000';
const parsed = new URL(configured);
if (
  !['http:', 'https:'].includes(parsed.protocol) ||
  parsed.username ||
  parsed.password ||
  parsed.pathname !== '/' ||
  parsed.search ||
  parsed.hash
)
  throw new Error('SITE_URL must be an HTTP(S) public origin');
export const siteUrl = parsed.origin;
export const siteDescription =
  'برنامه تمرینی قدرتی و WOD کراس‌فیت با ارسلان ظفر؛ تقویم جلسات، برنامه‌های AMRAP، EMOM و TABATA و دسترسی خصوصی به نسخه‌های تمرین در تیم ظفر.';
