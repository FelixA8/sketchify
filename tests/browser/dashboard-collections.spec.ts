import { expect, test } from '@playwright/test';

test('sort, search by keyboard and organize projects without dragging', async ({ page }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const names = page.locator('article strong');
  await page.goto('/app');
  await expect(button('Import projects')).toBeEnabled();
  await page.locator('input[type=file]').setInputFiles(['Zen', 'Atlas'].map(name => ({
    name: name + '.excalidraw', mimeType: 'application/json', buffer: Buffer.from('{"elements":[]}'),
  })));
  await expect(names).toHaveCount(2);
  await page.getByRole('combobox', { name: 'Sort projects Last edited' }).click();
  await page.getByRole('option', { name: 'Name A–Z' }).click();
  await expect(names).toHaveText(['Atlas', 'Zen']);
  await page.keyboard.press('Control+p');
  const search = page.getByRole('searchbox', { name: 'Quick search' });
  await expect(search).toBeFocused();
  await page.keyboard.type('zen');
  await expect(names).toHaveText(['Zen']);
  await search.clear();

  await button('New collection').click();
  await page.getByLabel('Collection name').fill('Design');
  await button('Create').click();
  await expect(page.getByRole('heading', { name: 'Design' })).toBeVisible();
  await button('All projects').click();
  await button('Project actions for Atlas').click();
  await button('Move to…').click();
  await page.getByRole('combobox', { name: 'Collection', exact: true }).selectOption({ label: 'Design' });
  await button('Move').click();
  await expect(page.locator('article small').first()).toHaveText('Design');
  await button('Design').click();
  await expect(names).toHaveText(['Atlas']);

  await button('Collection actions for Design').click();
  await button('Rename').click();
  await page.getByLabel('Collection name').fill('Engineering');
  await button('Save').click();
  await expect(page.locator('article small')).toHaveText('Engineering');
  await button('Collection actions for Engineering').click();
  await button('Delete collection').click();
  await button('Delete').click();
  await expect(names).toHaveText(['Atlas', 'Zen']);
  await page.reload();
  await expect(names).toHaveCount(2);
  await expect(button('Engineering')).toHaveCount(0);
  await expect(page.locator('article small')).toHaveText(['1 page', '1 page']);
});

test('sort menu follows the dashboard theme and supports keyboard navigation', async ({ page, browserName }) => {
  await page.goto('/app');
  await expect(page.getByRole('button', { name: 'Create project' })).toBeEnabled();
  const sort = page.getByRole('combobox', { name: /^Sort projects/ });
  const menu = page.getByRole('listbox', { name: 'Sort projects' });
  for (const theme of ['light', 'dark']) {
    await page.setViewportSize({ width: 1366, height: 850 });
    if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark mode' }).click();
    for (const width of [1366, 320]) {
      await page.setViewportSize({ width, height: 850 });
      await sort.press('Enter');
      await expect(menu).toBeVisible();
      await expect(menu.getByRole('option', { selected: true })).toHaveText('Last edited');
      const panel = await page.locator('.db aside').evaluate(el => {
        const style = getComputedStyle(el);
        return { background: style.backgroundColor, color: style.color };
      });
      await expect(menu).toHaveCSS('background-color', panel.background);
      await expect(menu).toHaveCSS('color', panel.color);
      await expect(sort).toHaveCSS('background-color', panel.background);
      await expect(menu).toBeInViewport({ ratio: 1 });
      if (browserName === 'chromium') await page.screenshot({ path: 'artifacts/dashboard/sort-' + width + '-' + theme + '.png' });
      await sort.press('ArrowDown');
      await sort.press('Escape');
      await expect(menu).toBeHidden();
      await expect(sort).toHaveText('Last edited');
      await sort.press('Home');
      await sort.press('ArrowDown');
      await sort.press('Enter');
      await expect(sort).toHaveText('Last created');
      expect(await sort.locator('span').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
      await sort.click();
      await page.getByRole('heading', { name: 'All projects' }).click();
      await expect(menu).toBeHidden();
      await sort.press('Home');
      await sort.press('Enter');
    }
  }
});
