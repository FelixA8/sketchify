const productionHost = process.env.VERCEL_PROJECT_PRODUCTION_URL;
const origin = process.env.SKETCHIFY_SITE_URL || (productionHost ? `https://${productionHost}` : undefined);

export function siteUrl(path: string): string | undefined {
  return origin ? new URL(path, origin).href : undefined;
}
