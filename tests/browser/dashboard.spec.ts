import { expect, test, type Page } from '@playwright/test';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const card = (page: Page, name: string) => page.getByRole('link', { name: 'Open ' + name, exact: true });

async function dashboard(page: Page) {
  await button(page, 'Main menu').click();
  await button(page, 'Project dashboard').click();
  await expect(page).toHaveURL(/\/app$/);
}

test('legacy drawing migrates once and editor saves stay with their own project', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('sketchify.scene.v1', JSON.stringify({
    elements: [{ id: 'box', type: 'rectangle', width: 200, height: 100, x: 150, y: 150, seed: 17 }],
    local: { name: 'Original' },
  })));
  await page.goto('/app');
  await expect(card(page, 'Original')).toBeVisible();
  await page.reload();
  await expect(page.locator('article')).toHaveCount(1);
  await button(page, 'Create project').click();
  await expect(page).toHaveURL(/\/editor\?id=/);
  await expect(page.locator('#welcome')).toBeVisible();
  await page.locator('#project-name-button').click();
  await page.locator('#project-name').fill('Prototype');
  await page.locator('#project-name').press('Enter');
  await page.keyboard.press('r');
  await page.mouse.move(380, 300);
  await page.mouse.down();
  await page.mouse.move(620, 470);
  await page.mouse.up();
  await page.locator('#undo-button').click();
  await expect(page.locator('#welcome')).toBeVisible();
  await page.locator('#redo-button').click();
  await dashboard(page);
  await expect(page.locator('article')).toHaveCount(2);
  await card(page, 'Prototype').click();
  await expect(page.locator('#project-name-button')).toHaveText('Prototype');
  await expect(page.locator('#welcome')).toBeHidden();
  await page.reload();
  await expect(page.locator('#project-name-button')).toHaveText('Prototype');
  await dashboard(page);
  await card(page, 'Original').click();
  await expect(page.locator('#project-name-button')).toHaveText('Original');
  await expect(page.locator('#welcome')).toBeHidden();
});

test('import, preview, organize, search, duplicate and restore', async ({ page }) => {
  await page.goto('/app');
  await expect(button(page, 'Import projects')).toBeEnabled();
  await page.locator('input[type=file]').setInputFiles('public/examples/launch-plan.sketchify');
  const original = card(page, 'Launch plan');
  await expect(original).toBeVisible();
  await expect.poll(() => original.locator('canvas').evaluate((canvas: HTMLCanvasElement) =>
    canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data.some(value => value > 0))).toBe(true);
  await button(page, 'Pin Launch plan').click();
  await expect(button(page, 'Unpin Launch plan')).toBeVisible();
  await button(page, 'New collection').click();
  await page.getByLabel('Collection name').fill('Design');
  await button(page, 'Create').click();
  await expect(page.getByRole('heading', { name: 'Design' })).toBeVisible();
  await button(page, 'All projects').click();
  await original.dragTo(button(page, 'Design'));
  await expect(page.locator('article small')).toHaveText('Design');
  await button(page, 'Design').click();
  await button(page, 'Project actions for Launch plan').click();
  await button(page, 'Duplicate').click();
  await expect(card(page, 'Launch plan copy')).toBeVisible();
  await button(page, 'Project actions for Launch plan copy').click();
  await button(page, 'Rename').click();
  await page.getByLabel('Project name').fill('Archive');
  await button(page, 'Save').click();
  await expect(card(page, 'Archive')).toBeVisible();
  await page.getByRole('searchbox').fill('ARCH');
  await expect(original).toBeHidden();
  await page.getByRole('searchbox').clear();
  await button(page, 'Project actions for Archive').click();
  await button(page, 'Move to trash').click();
  await expect(card(page, 'Archive')).toBeHidden();
  await button(page, 'Trash').click();
  await button(page, 'Restore Archive').click();
  await expect(button(page, 'Restore Archive')).toBeHidden();
  await page.reload();
  await button(page, 'Design').click();
  await expect(page.locator('article')).toHaveCount(2);
  await button(page, 'Pinned').click();
  await expect(original).toBeVisible();
  await expect(page.locator('article')).toHaveCount(1);
});

test('right-click opens the same project actions as the three-dot button', async ({ page }) => {
  await page.goto('/app');
  await expect(button(page, 'Import projects')).toBeEnabled();
  await page.locator('input[type=file]').setInputFiles('public/examples/launch-plan.sketchify');
  const project = card(page, 'Launch plan');
  const menu = page.locator('article .db-popup:popover-open');

  await button(page, 'Project actions for Launch plan').click();
  await expect(menu).toBeVisible();
  const actions = await menu.getByRole('button').allTextContents();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();

  await project.locator('.db-preview').click({ button: 'right' });
  await expect(menu.getByRole('button')).toHaveText(actions);
  await expect(page).toHaveURL(/\/app$/);
  await expect(button(page, 'Rename')).toBeFocused();
  await button(page, 'Duplicate').click();
  await expect(menu).toBeHidden();

  const copy = card(page, 'Launch plan copy');
  await copy.getByText('Launch plan copy', { exact: true }).click({ button: 'right' });
  await button(page, 'Rename').click();
  await expect(page.getByLabel('Project name')).toHaveValue('Launch plan copy');
  await button(page, 'Cancel').click();
  await expect(project).toBeVisible();
  await expect(copy).toBeVisible();
});

test('mobile navigation, theme and invalid imports', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/app');
  await expect(button(page, 'Import projects')).toBeEnabled();
  await page.locator('input[type=file]').setInputFiles({ name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('{') });
  await expect(page.getByRole('alert').filter({ hasText: 'broken.json' })).toBeVisible();
  await button(page, 'Open navigation').click();
  await button(page, 'Switch to dark mode').click();
  await button(page, 'Trash').click();
  await expect(page.getByRole('heading', { name: 'Trash' })).toBeVisible();
  await page.reload();
  await expect(page.locator('html')).toHaveClass(/dark/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await expect(page.locator('article')).toHaveCount(0);
});

test('dashboard previews fit desktop and mobile in both themes', async ({ page, browserName }) => {
  await page.goto('/app');
  await expect(button(page, 'Import projects')).toBeEnabled();
  await page.locator('input[type=file]').setInputFiles('public/examples/launch-plan.sketchify');
  await expect(card(page, 'Launch plan')).toBeVisible();
  await button(page, 'New collection').click();
  await page.getByLabel('Collection name').fill('Product design');
  await button(page, 'Create').click();
  await expect(page.getByRole('heading', { name: 'Product design' })).toBeVisible();
  await button(page, 'All projects').click();
  await button(page, 'Pin Launch plan').click();
  await expect(button(page, 'Unpin Launch plan')).toBeVisible();
  await expect.poll(() => page.locator('article canvas').evaluate((canvas: HTMLCanvasElement) =>
    canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data.some(value => value > 0))).toBe(true);
  for (const theme of ['light', 'dark']) {
    await page.setViewportSize({ width: 1366, height: 850 });
    if (theme === 'dark') await button(page, 'Switch to dark mode').click();
    for (const width of [1366, 390]) {
      await page.setViewportSize({ width, height: 850 });
      await expect(card(page, 'Launch plan')).toBeInViewport();
      expect(await page.locator('main').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
      if (browserName === 'chromium') await page.screenshot({ path: 'artifacts/dashboard/' + width + '-' + theme + '.png' });
    }
  }
});

test('opening a file in a library editor keeps the previous project and rejects missing ids', async ({ page }) => {
  await page.goto('/app');
  await button(page, 'Create project').click();
  await page.locator('#project-name-button').click();
  await page.locator('#project-name').fill('Keep me');
  await page.locator('#project-name').press('Enter');
  await page.locator('#open-file').setInputFiles('public/examples/launch-plan.sketchify');
  await expect(page.locator('#project-name-button')).toHaveText('Launch plan');
  await dashboard(page);
  await expect(card(page, 'Keep me')).toBeVisible();
  await expect(card(page, 'Launch plan')).toBeVisible();
  await page.goto('/editor?id=missing');
  await expect(page.getByText(/Project unavailable/)).toBeVisible();
  await page.getByRole('link', { name: 'Project dashboard' }).click();
  await expect(page.locator('article')).toHaveCount(2);
});

test('Trash confirms permanent deletion and discards stale editor checkpoints', async ({ page, browserName }) => {
  await page.goto('/app');
  await expect(button(page, 'Import projects')).toBeEnabled();
  await page.locator('input[type=file]').setInputFiles('public/examples/launch-plan.sketchify');
  const href = await card(page, 'Launch plan').getAttribute('href');
  const id = new URL(href!, page.url()).searchParams.get('id');
  await button(page, 'Project actions for Launch plan').click();
  await button(page, 'Move to trash').click();
  await expect(card(page, 'Launch plan')).toBeHidden();
  await button(page, 'Trash').click();
  const remove = button(page, 'Delete Launch plan permanently');
  await remove.click();
  await expect(page.getByRole('dialog')).toContainText('Launch plan');
  await button(page, 'Cancel').click();
  await expect(button(page, 'Restore Launch plan')).toBeVisible();
  if (browserName === 'chromium') {
    for (const theme of ['light', 'dark']) {
      await page.setViewportSize({ width: 1366, height: 850 });
      if (theme === 'dark') await button(page, 'Switch to dark mode').click();
      for (const width of [1366, 320]) {
        await page.setViewportSize({ width, height: 850 });
        await expect(remove).toBeInViewport({ ratio: 1 });
        await page.screenshot({ path: 'artifacts/dashboard/trash-' + width + '-' + theme + '.png' });
      }
    }
  }
  await remove.click();
  await button(page, 'Delete permanently').click();
  await expect(page.getByText('Trash is empty.')).toBeVisible();
  const key = 'sketchify.pending.' + id;
  await page.evaluate(key => localStorage.setItem(key, '{}'), key);
  await page.setViewportSize({ width: 1366, height: 850 });
  await page.reload();
  await expect(button(page, 'Import projects')).toBeEnabled();
  await expect(card(page, 'Launch plan')).toBeHidden();
  await button(page, 'Trash').click();
  await expect(page.getByText('Trash is empty.')).toBeVisible();
  expect(await page.evaluate(key => localStorage.getItem(key), key)).toBeNull();
});

test('a stale Trash dialog cannot delete a project restored in another tab', async ({ page, context }) => {
  await page.goto('/app');
  await expect(button(page, 'Import projects')).toBeEnabled();
  await page.locator('input[type=file]').setInputFiles('public/examples/launch-plan.sketchify');
  await button(page, 'Project actions for Launch plan').click();
  await button(page, 'Move to trash').click();
  await expect(card(page, 'Launch plan')).toBeHidden();
  await button(page, 'Trash').click();
  await button(page, 'Delete Launch plan permanently').click();
  const other = await context.newPage();
  await other.goto('/app');
  await button(other, 'Trash').click();
  await button(other, 'Restore Launch plan').click();
  await expect(other.getByText('Trash is empty.')).toBeVisible();
  await button(page, 'Delete permanently').click();
  await expect(page.getByRole('dialog')).toContainText('This project is no longer in Trash.');
  await page.reload();
  await expect(card(page, 'Launch plan')).toBeVisible();
});
