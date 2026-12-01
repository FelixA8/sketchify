import type { MetadataRoute } from 'next';
import { siteUrl } from './site-url';

export const dynamic = 'force-static';

export default function sitemap(): MetadataRoute.Sitemap {
  const url = siteUrl('/online-whiteboard');
  return url ? [{ url }] : [];
}
