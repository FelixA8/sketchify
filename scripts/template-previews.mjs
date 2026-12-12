// Exports each template from the running app into public/templates/.
// Run `npm run build && npm start`, then `node scripts/template-previews.mjs`.
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const base = process.env.SKETCHIFY_PREVIEW_URL || 'http://127.0.0.1:3000';
const browser = await chromium.launch();
try {
  for (const id of ['monthly-budget', 'daily-calories', 'weekly-sprint', 'project-roadmap']) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(`${base}/app?template=${id}`);
    await page.locator('#save-state').getByText('Saved on this device').waitFor();
    await page.evaluate(() => document.fonts.ready);
    await page.getByRole('button', { name: 'Main menu', exact: true }).click();
    await page.getByRole('button', { name: 'Export image', exact: true }).click();
    const downloading = page.waitForEvent('download');
    await page.getByRole('button', { name: 'PNG', exact: true }).click();
    await (await downloading).saveAs(fileURLToPath(new URL(`../public/templates/${id}.png`, import.meta.url)));
    await page.close();
  }
} finally {
  await browser.close();
}
