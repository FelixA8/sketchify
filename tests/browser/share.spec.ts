import { expect, test } from '@playwright/test';

test('a shared link opens a read-only view and needs its key', async ({ page, browser }) => {
  await page.goto('/editor');
  await page.keyboard.press('r');
  await page.mouse.move(400, 300); await page.mouse.down(); await page.mouse.move(600, 450); await page.mouse.up();
  await page.getByRole('button', { name: /menu/i }).first().click();
  await page.getByRole('button', { name: 'Share read-only link' }).click();
  await page.getByRole('button', { name: 'Create link' }).click();
  const link = await page.locator('#share-link').inputValue();
  expect(link).toMatch(/\/view#json=[\w-]{22},[\w-]{22}$/);

  const context = await browser.newContext(), viewer = await context.newPage();
  const requested: string[] = [];
  viewer.on('request', request => requested.push(request.url()));
  await viewer.goto(link);
  await expect(viewer.getByRole('img', { name: /Shared drawing/ })).toBeVisible();
  await expect(viewer.locator('#canvas')).toHaveCount(0);
  const key = link.split(',')[1];
  expect(requested.filter(url => url.includes('/api/')).join()).not.toContain(key);
  await viewer.screenshot({ path: 'test-results/share-view.png' });

  await viewer.goto(link.slice(0, -22) + 'A'.repeat(22));
  await expect(viewer.getByRole('main').getByRole('alert')).toContainText('Could not decrypt');
  await context.close();
});
