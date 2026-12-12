import type { Metadata } from 'next';

export const siteOrigin = new URL(process.env.SKETCHIFY_SITE_URL ||
  `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL || 'trysketchify.vercel.app'}`);

export const siteIcons: Metadata['icons'] = {
  icon: [{ url: '/favicon.ico', sizes: '16x16 32x32 48x48' }, { url: '/favicon-32.png', type: 'image/png', sizes: '32x32' }],
  apple: { url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
};

export const socialImageSize = { width: 1200, height: 630 };

interface PublicPage {
  title: string;
  description: string;
  path: string;
  image: { url: string; alt: string };
}

export function pageMetadata({ title, description, path, image }: PublicPage): Metadata {
  const images = [{ ...image, ...socialImageSize, type: 'image/png' }];
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { title, description, type: 'website', url: path, siteName: 'Sketchify', images },
    twitter: { card: 'summary_large_image', title, description, images },
  };
}
