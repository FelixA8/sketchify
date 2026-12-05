import type { Metadata } from 'next';

export const siteOrigin = new URL(process.env.SKETCHIFY_SITE_URL ||
  `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL || 'trysketchify.vercel.app'}`);

export const siteIcons: Metadata['icons'] = {
  icon: [{ url: '/favicon.ico', sizes: '16x16 32x32 48x48' }, { url: '/favicon-32.png', type: 'image/png', sizes: '32x32' }],
  apple: { url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
};
