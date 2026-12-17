import { createHash } from 'node:crypto';
import { expect, test } from '@playwright/test';

const landings = [
  { path: '/visual-budget-planner', title: 'Visual budget planner', label: 'Use the budget template', href: '/editor?template=monthly-budget' },
  { path: '/visual-habit-board', title: 'Visual habit board', label: 'Make a habit board', href: '/app' },
  { path: '/whiteboard-with-pages-and-layers', title: 'Whiteboard with pages & layers', label: 'Open the whiteboard', href: '/app' },
];

test.describe('crawlable landing pages', () => {
  test.use({ javaScriptEnabled: false });

  test('the homepage and sitemap discover each page and each page serves its own social card', async ({ page, request }) => {
    const descriptions = new Set<string>();
    const cards = new Set<string>();
    const sitemap = await request.get('/sitemap.xml');
    expect(sitemap.ok()).toBe(true);
    const xml = await sitemap.text();

    for (const { path, title, label, href } of landings) {
      await page.goto('/');
      await page.getByRole('navigation', { name: 'More ways to use Sketchify' }).getByRole('link', { name: title, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`${path}$`));
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
      await expect(page).toHaveTitle(`${title} | Sketchify`);
      await expect(page.getByRole('main').getByRole('link', { name: label, exact: true })).toHaveAttribute('href', href);
      await expect(page.locator('meta[name="robots"][content*="noindex"]')).toHaveCount(0);

      const canonical = new URL((await page.locator('link[rel="canonical"]').getAttribute('href'))!);
      expect(canonical.pathname).toBe(path);
      expect(xml).toContain(`<loc>${canonical.href}</loc>`);
      const description = await page.locator('meta[name="description"]').getAttribute('content');
      expect(description).toBeTruthy();
      descriptions.add(description!);
      await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', canonical.href);
      await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', `${title} | Sketchify`);
      await expect(page.locator('meta[property="og:description"]')).toHaveAttribute('content', description!);
      await expect(page.locator('meta[property="og:image:alt"]')).toHaveAttribute('content', /Sketchify/);
      await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute('content', 'summary_large_image');

      const imageUrl = new URL((await page.locator('meta[property="og:image"]').getAttribute('content'))!);
      expect(imageUrl.href).toBe(new URL(`/og${path}.png`, canonical).href);
      await expect(page.locator('meta[name="twitter:image"]')).toHaveAttribute('content', imageUrl.href);
      const card = await request.get(imageUrl.pathname);
      expect(card.ok()).toBe(true);
      expect(card.headers()['content-type']).toMatch(/^image\/png/);
      const png = await card.body();
      expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
      cards.add(createHash('sha256').update(png).digest('hex'));
    }

    expect(descriptions.size).toBe(landings.length);
    expect(cards.size).toBe(landings.length);
    expect((await request.get('/og/unknown.png')).status()).toBe(404);
    expect((await request.get('/unknown-use-case')).status()).toBe(404);
  });
});

for (const { path, title } of landings) {
  test(`${title} fits a phone and a desktop in both system themes`, async ({ page }, testInfo) => {
    for (const [width, height] of [[390, 844], [1440, 900]]) {
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.setViewportSize({ width, height });
        await page.emulateMedia({ colorScheme });
        await page.goto(path);
        const preview = page.getByRole('main').getByRole('img');
        await expect(preview).toBeVisible();
        if (await preview.evaluate(element => element instanceof HTMLImageElement)) {
          await expect.poll(() => preview.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

        if (testInfo.project.name === 'chromium') {
          await page.evaluate(() => document.fonts.ready);
          const device = width < 700 ? 'mobile' : 'desktop';
          await page.screenshot({ path: `artifacts/seo${path}/${device}-${colorScheme}.png`, fullPage: true });
        }
      }
    }
  });
}

test('the budget landing opens an editable template', async ({ page }) => {
  await page.goto('/visual-budget-planner');
  await page.getByRole('link', { name: 'Use the budget template' }).click();
  await expect(page).toHaveURL(/\/editor$/);
  await expect(page.locator('#save-state')).toHaveText('Saved on this device');
  await page.getByRole('button', { name: 'Toggle pages and layers' }).click();
  await expect(page.getByRole('button', { name: 'Visual Monthly Budget', exact: true })).toHaveAttribute('aria-current', 'page');
});
