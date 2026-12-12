import type { MetadataRoute } from 'next';
import { siteOrigin } from './site-metadata';
import { useCases, getUseCasePath } from './use-cases';

export const dynamic = 'force-static';

export default function sitemap(): MetadataRoute.Sitemap {
  const paths = ['/', '/templates', ...useCases.map(({ slug }) => getUseCasePath(slug))];
  return paths.map(path => ({ url: new URL(path, siteOrigin).href }));
}
