import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { seedStorage, waitForInitialSave } from './storage';

interface Saved { id: string; type: string; x: number; y: number; width: number; height: number; text: string; containerId?: string | null; numberBlock?: { name: string } }

async function project(page: Page) {
  await expect(page.locator('#save-state')).toHaveText('Saved on this device');
  return page.evaluate(() => JSON.parse(localStorage.getItem('sketchify.scene.v1')!));
}
async function activePage(page: Page) {
  const saved = await project(page);
  return saved.project.pages.find((entry: { id: string }) => entry.id === saved.project.activePageId) as { name: string; pan: { x: number; y: number }; zoom: number; elements: Saved[] };
}
async function use(page: Page, name: string) {
  await page.goto('/templates');
  await page.getByRole('link', { name: `Use template: ${name}` }).click();
  await expect(page).toHaveURL(/\/editor$/);
}
async function find(page: Page, match: (element: Saved, elements: Saved[]) => boolean) {
  const { elements, pan, zoom } = await activePage(page);
  const element = elements.find(element => match(element, elements))!;
  return { ...element, zoom, center: { x: pan.x + (element.x + element.width / 2) * zoom, y: pan.y + (element.y + element.height / 2) * zoom } };
}
const block = (name: string) => (element: Saved) => element.numberBlock?.name === name;
const cardWith = (value: string) => (element: Saved, elements: Saved[]) => element.type === 'rectangle' && elements.some(label => label.containerId === element.id && label.text.startsWith(value));
const textWith = (value: string) => (element: Saved) => element.type === 'text' && element.text.startsWith(value);
const result = (page: Page, name: string) => page.getByRole('status', { name: `${name} result` });

async function enter(page: Page, name: string, value: string) {
  const { center } = await find(page, block(name));
  await page.mouse.dblclick(center.x, center.y);
  await page.locator('#text-editor').fill(value);
  await page.locator('#text-editor').press('ControlOrMeta+Enter');
  await expect(page.locator('#text-editor')).toBeHidden();
}
async function select(page: Page, name: string) {
  const { center } = await find(page, block(name));
  await page.mouse.click(center.x, center.y);
}
async function drag(page: Page, card: string, column: string, down: number) {
  const from = await find(page, cardWith(card)), to = await find(page, textWith(column));
  await page.mouse.move(from.center.x, from.center.y - from.height * from.zoom * .35);
  await page.mouse.down();
  // Drop into a free slot, keeping the card's left edge inside the new column.
  await page.mouse.move(to.center.x - to.width * to.zoom / 2 + from.width * from.zoom / 2, from.center.y - from.height * from.zoom * .35 + down * from.zoom, { steps: 8 });
  await page.mouse.up();
  return from;
}

test('existing work stays, and refresh does not add another copy', async ({ page }) => {
  await seedStorage(page, { elements: [{ id: 'mine', type: 'rectangle', x: 100, y: 100, width: 120, height: 80, seed: 1 }], local: {} });
  await page.goto('/editor');
  // The seeded scene is saved in the project format after a short debounce.
  await waitForInitialSave(page);
  const before = (await project(page)).project.pages[0];
  await use(page, 'Visual Monthly Budget');
  let saved = (await project(page)).project;
  expect(saved.pages.map((entry: { name: string }) => entry.name)).toEqual(['Page 1', 'Visual Monthly Budget']);
  expect(saved.pages[0]).toEqual(before);
  await page.reload();
  expect((await project(page)).project.pages).toHaveLength(2);
  await use(page, 'Visual Monthly Budget');
  saved = (await project(page)).project;
  expect(saved.pages.map((entry: { name: string }) => entry.name)).toEqual(['Page 1', 'Visual Monthly Budget', 'Visual Monthly Budget 2']);
  expect(saved.pages[0]).toEqual(before);
});

test('changing rent updates what is left, through undo, reload, and save to file', async ({ page }) => {
  await use(page, 'Visual Monthly Budget');
  expect((await project(page)).project.pages).toHaveLength(1);
  await enter(page, 'rent', '1600');
  await select(page, 'left_to_budget');
  await expect(result(page, 'left_to_budget')).toHaveText('$940');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  // Undo clears the selection that shows the result.
  await select(page, 'left_to_budget');
  await expect(result(page, 'left_to_budget')).toHaveText('$1,140');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await page.reload();
  await expect.poll(async () => (await find(page, textWith('$940'))).text).toBe('$940');
  const downloading = page.waitForEvent('download');
  await page.locator('#canvas').focus();
  await page.keyboard.press('ControlOrMeta+s');
  const file = await downloading;
  await page.locator('#open-file').setInputFiles({ name: file.suggestedFilename(), mimeType: 'application/json', buffer: await readFile((await file.path())!) });
  await expect(page.locator('#toast')).toHaveText('Project opened.');
  expect((await find(page, textWith('$940'))).text).toBe('$940');
});

test('a meal entered by hand updates the daily total', async ({ page }) => {
  await use(page, 'Daily Calories');
  await enter(page, 'lunch', '650');
  await enter(page, 'dinner', '700');
  await select(page, 'daily_total');
  await expect(result(page, 'daily_total')).toHaveText('1,350');
});

test('a sprint task moves into In progress without moving the columns', async ({ page }) => {
  await use(page, 'Weekly Sprint');
  const heading = await find(page, textWith('In progress'));
  const before = await drag(page, 'Draft the signup page', 'In progress', 160);
  await expect.poll(async () => (await find(page, cardWith('Draft the signup page'))).x).toBeGreaterThan(before.x + 200);
  expect((await find(page, textWith('In progress'))).x).toBe(heading.x);
});

test('a milestone moves and its date can be edited', async ({ page }) => {
  await use(page, 'Project Roadmap');
  const before = await drag(page, 'Private beta', 'Later', 136);
  await expect.poll(async () => (await find(page, cardWith('Private beta'))).x).toBeGreaterThan(before.x + 400);
  const card = await find(page, cardWith('Private beta'));
  await page.mouse.dblclick(card.center.x, card.center.y);
  await page.locator('#text-editor').fill('Private beta\nOwner: Sam\nDate: 2027-01-15');
  await page.locator('#text-editor').press('ControlOrMeta+Enter');
  await expect(page.locator('#text-editor')).toBeHidden();
  await expect.poll(async () => (await find(page, textWith('Private beta'))).text).toContain('2027-01-15');
  await page.reload();
  await expect.poll(async () => (await find(page, textWith('Private beta'))).text).toContain('2027-01-15');
});

test('the templates page and a new copy fit a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/templates');
  await expect(page.getByRole('link', { name: /^Use template:/ })).toHaveCount(4);
  for (const image of await page.getByRole('img', { name: /^Preview of/ }).all()) {
    await image.scrollIntoViewIfNeeded();
    await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(0);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'artifacts/templates-mobile.png', fullPage: true });
  await page.getByRole('link', { name: 'Use template: Weekly Sprint' }).click();
  await expect(page).toHaveURL(/\/editor$/);
  expect((await activePage(page)).name).toBe('Weekly Sprint');
  await page.screenshot({ path: 'artifacts/template-sprint-mobile.png' });
});

test('a template opens in dark mode on desktop', async ({ page }) => {
  await seedStorage(page, { elements: [], local: { theme: 'dark', sidebar: true } });
  await page.goto('/editor?template=monthly-budget');
  await expect(page).toHaveURL(/\/editor$/);
  await page.screenshot({ path: 'artifacts/template-budget-dark.png' });
});

test('the editor menu leads to templates and says where earlier work went', async ({ page }) => {
  await seedStorage(page, { elements: [{ id: 'mine', type: 'rectangle', x: 100, y: 100, width: 120, height: 80, seed: 1 }], local: {} });
  await page.goto('/editor');
  await page.getByRole('button', { name: 'Main menu', exact: true }).click();
  await page.getByRole('link', { name: 'Templates', exact: true }).click();
  await expect(page).toHaveURL(/\/templates$/);
  await expect(page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Templates' })).toHaveAttribute('aria-current', 'page');
  await page.getByRole('link', { name: 'Use template: Daily Calories' }).click();
  await expect(page.locator('#toast')).toHaveText('Added as a new page. Your other pages are in Pages and layers.');
  expect((await project(page)).project.pages).toHaveLength(2);
});
