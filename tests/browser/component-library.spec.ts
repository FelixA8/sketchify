import { expect, test } from '@playwright/test';

test('personal components persist, respect project scope and insert as undoable copies', async ({ page }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const library = button('Personal component library');
  const search = page.getByRole('searchbox');
  await page.goto('/app');
  await button('Create project').click();
  await expect(page.locator('#welcome')).toBeVisible();
  const rectangle = page.locator('[data-tool="rectangle"]');
  await rectangle.click();
  await expect(rectangle).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.move(370, 300);
  await page.mouse.down();
  await page.mouse.move(580, 420);
  await page.mouse.up();
  await expect(page.locator('#selection-info')).toHaveText('1 selected');
  await page.keyboard.press('Meta+l');
  await expect(search).toBeFocused();
  for (const [name, scope] of [['Service', 'project'], ['Worker', 'global']]) {
    await button('Save selection').click();
    await page.getByLabel('Component name', { exact: true }).fill(name);
    const dropdown = page.getByRole('combobox', { name: /^Save to / });
    await expect(dropdown).toHaveText('This project');
    await dropdown.click();
    await expect(page.getByRole('option', { selected: true })).toHaveText('This project');
    if (scope === 'project') {
      await dropdown.press('Escape');
      await expect(page.getByRole('listbox')).toBeHidden();
    } else {
      await page.getByRole('option', { name: /^Global/ }).click();
      await expect(dropdown).toHaveText(/^Global/);
    }
    await button('Save component').click();
    await expect(button('Insert ' + name)).toBeVisible();
  }
  await page.reload();
  await library.click();
  await expect(button('Insert Service')).toBeVisible();
  await search.fill('SERV');
  await expect(button('Insert Worker')).toHaveCount(0);
  await search.press('Enter');
  await expect(page.locator('#selection-info')).toHaveText('1 selected');
  await page.locator('#undo-button').click();
  await expect(page.locator('#selection-info')).toHaveText('1 elements');
  await page.locator('#redo-button').click();
  await expect(page.locator('#selection-info')).toHaveText('2 elements');
  await page.goto('/app');
  await button('Create project').click();
  await library.click();
  await expect(button('Insert Worker')).toBeVisible();
  await expect(button('Insert Service')).toHaveCount(0);
  await button('Insert Worker').click();
  await expect(page.locator('#selection-info')).toHaveText('1 selected');
  await library.click();
  await button('Remove Worker').click();
  await button('Remove').click();
  await expect(search).toBeVisible();
  await expect(button('Insert Worker')).toHaveCount(0);
  await page.reload();
  await library.click();
  await expect(page.getByText('Select objects on the canvas to save them here.')).toBeVisible();
  await expect(button('Insert Worker')).toHaveCount(0);
});

test('a saved table keeps its cells and redirects formulas to the inserted copy', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/editor');
  await page.locator('[data-tool="table"]').click();
  await page.mouse.click(500, 300);
  await page.mouse.click(570, 322);
  await page.keyboard.type('10');
  await page.keyboard.press('Enter');
  await page.mouse.click(710, 322);
  await page.keyboard.type('=A1*2');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await page.locator('#canvas').focus();
  await page.keyboard.press('ControlOrMeta+a');
  const library = page.getByRole('button', { name: 'Personal component library' });
  await library.click();
  await page.getByRole('button', { name: 'Save selection' }).click();
  await page.getByLabel('Component name', { exact: true }).fill('Budget');
  await page.getByRole('button', { name: 'Save component' }).click();
  const insert = page.getByRole('button', { name: 'Insert Budget' });
  await expect(insert).toBeVisible();
  await expect(page.locator('#save-state')).toHaveText('Saved on this device');
  await page.reload();
  await library.click();
  await insert.click();
  await expect(page.locator('#save-state')).toHaveText('Saved on this device');
  const elements = await page.evaluate(() => JSON.parse(localStorage.getItem('sketchify.scene.v1')!).elements);
  const tables = elements.filter((item: { type: string }) => item.type === 'table');
  expect(tables).toHaveLength(2);
  const cells = elements.filter((item: { containerId: string }) => item.containerId === tables[1].id);
  expect(cells.map((item: { text: string }) => item.text)).toEqual(['10', '20']);
  expect(cells[1].cell.references[0].targetId).toBe(cells[0].id);
});
