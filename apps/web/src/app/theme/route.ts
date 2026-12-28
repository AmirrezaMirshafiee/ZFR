import { NextResponse, type NextRequest } from 'next/server';
import { themeAge, themeCookie } from '@/lib/theme';

export function POST(request: NextRequest) {
  const origin = request.headers.get('origin');
  const theme = request.nextUrl.searchParams.get('mode');
  if (
    !origin ||
    !URL.canParse(origin) ||
    new URL(origin).host !== request.headers.get('host') ||
    (request.headers.has('sec-fetch-site') &&
      request.headers.get('sec-fetch-site') !== 'same-origin')
  ) {
    return new Response(null, { status: 403 });
  }
  if (theme !== 'light' && theme !== 'dark') return new Response(null, { status: 400 });
  const response = new NextResponse(null, {
    status: 303,
    headers: { Location: '/', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
  });
  response.cookies.set(themeCookie, theme, {
    path: '/',
    maxAge: themeAge,
    sameSite: 'lax',
    secure: origin.startsWith('https:'),
  });
  return response;
}
