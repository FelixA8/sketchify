import type { MetadataRoute } from 'next';
import { siteOrigin } from './site-metadata';

export const dynamic = 'force-static';

export default function sitemap(): MetadataRoute.Sitemap {
  return [{ url: new URL('/', siteOrigin).href }];
}
