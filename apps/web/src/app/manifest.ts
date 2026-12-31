import type { MetadataRoute } from 'next';
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'تیم ظفر | ارسلان ظفر',
    short_name: 'تیم ظفر',
    description: 'پنل مربی و شاگردان ورزشی',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#f3f3f5',
    theme_color: '#0d1217',
    lang: 'fa',
    dir: 'rtl',
    icons: [
      { src: '/pwa-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/pwa-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/pwa-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
    ],
  };
}
