import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

async function savedElements(page: Page) {
  await expect(page.locator('#save-state')).toHaveText('Saved on this device');
  return page.evaluate(() => JSON.parse(localStorage.getItem('sketchify.scene.v1')!).elements);
}
const texts = async (page: Page) => (await savedElements(page)).filter((element: { type: string }) => element.type === 'text').map((element: { text: string }) => element.text);
const table = async (page: Page) => (await savedElements(page)).find((element: { type: string }) => element.type === 'table');

async function chooseTableTool(page: Page) {
  await page.goto('/app');
  await page.getByRole('navigation', { name: 'Drawing tools' }).getByRole('button', { name: 'Table', exact: true }).click();
}

async function insertTable(page: Page, x: number, y: number) {
  await chooseTableTool(page);
  await page.mouse.click(x, y);
}

async function hasCanvasInk(page: Page, x: number, y: number) {
  return page.locator('#canvas').evaluate(async (canvas: HTMLCanvasElement, { x, y }) => {
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const scale = devicePixelRatio;
    const pixels = canvas.getContext('2d')!.getImageData((x - 5) * scale, (y - 5) * scale, 11 * scale, 11 * scale).data;
    return pixels.some((value, index) => index % 4 === 3 && value > 0);
  }, { x, y });
}

test('dragging out a table previews its drawn size without flashing the default size', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await chooseTableTool(page);
  await page.mouse.move(500, 300);
  await page.mouse.down();
  // The far edge of the default table would be visible here if rendered on pointer-down.
  expect(await hasCanvasInk(page, 920, 350)).toBe(false);
  await page.mouse.move(503, 302);
  expect(await hasCanvasInk(page, 500, 335)).toBe(false);

  await page.mouse.move(680, 390);
  expect(await hasCanvasInk(page, 680, 345)).toBe(true);
  expect(await hasCanvasInk(page, 920, 350)).toBe(false);

  // Once a drag starts, returning to the origin keeps the minimum size live.
  await page.mouse.move(501, 301);
  expect(await hasCanvasInk(page, 596, 335)).toBe(true);
  expect(await hasCanvasInk(page, 680, 345)).toBe(false);

  await page.mouse.move(360, 210);
  expect(await hasCanvasInk(page, 360, 255)).toBe(true);
  await page.mouse.up();
  expect(await table(page)).toMatchObject({ x: 360, y: 210, width: 140, height: 90 });
  expect(await hasCanvasInk(page, 360, 255)).toBe(true);
  await page.keyboard.press('ControlOrMeta+z');
  expect(await savedElements(page)).toEqual([]);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  expect(await table(page)).toMatchObject({ x: 360, y: 210, width: 140, height: 90 });
  await page.reload();
  expect(await table(page)).toMatchObject({ x: 360, y: 210, width: 140, height: 90 });
});

test('a click places the default table and its resize handle works immediately', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await chooseTableTool(page);
  await page.mouse.move(500, 300);
  await page.mouse.down();
  await page.mouse.move(503, 302);
  await page.mouse.up();
  await page.mouse.move(920, 432);
  await page.mouse.down();
  await page.mouse.move(830, 480);
  expect(await hasCanvasInk(page, 830, 360)).toBe(true);
  expect(await hasCanvasInk(page, 920, 350)).toBe(false);
  await page.mouse.up();
  expect(await table(page)).toMatchObject({ x: 500, y: 300, width: 330, height: 180 });
  await page.keyboard.press('ControlOrMeta+z');
  expect(await table(page)).toMatchObject({ x: 500, y: 300, width: 420, height: 132 });
});

test('canceling table placement removes the preview and keeps the canvas empty', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await chooseTableTool(page);
  await page.mouse.move(500, 300);
  await page.mouse.down();
  await page.mouse.move(680, 390);
  expect(await hasCanvasInk(page, 680, 345)).toBe(true);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  expect(await hasCanvasInk(page, 680, 345)).toBe(false);
  await expect(page.getByRole('region', { name: 'Empty canvas' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
  expect(await savedElements(page)).toEqual([]);
});

test('conditional totals and rounding recalculate after edits, undo, redo, and reload', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await insertTable(page, 500, 300);
  await page.mouse.click(570, 322);
  await page.keyboard.type('10');
  await page.keyboard.press('Enter');
  await page.keyboard.type('5');
  await page.keyboard.press('Enter');

  const input = '=IFERROR(ROUND(SUMIF(A1:A2,">=8")/3,2),0)';
  await page.mouse.click(710, 322);
  await page.keyboard.type(input);
  await page.keyboard.press('Enter');
  expect(await texts(page)).toEqual(['10', '5', '3.33']);

  await page.mouse.click(570, 366);
  await page.keyboard.type('8');
  await page.keyboard.press('Enter');
  expect(await texts(page)).toEqual(['10', '8', '6']);
  await page.keyboard.press('ControlOrMeta+z');
  expect(await texts(page)).toEqual(['10', '5', '3.33']);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  expect(await texts(page)).toEqual(['10', '8', '6']);
  await page.reload();
  expect(await texts(page)).toEqual(['10', '8', '6']);
  const elements = await savedElements(page);
  expect(elements).toEqual(expect.arrayContaining([expect.objectContaining({ cell: expect.objectContaining({ input }) })]));
});

test('build a table with formulas, structure controls and merged cells', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await insertTable(page, 500, 300);

  await page.mouse.click(570, 322);
  await page.keyboard.type('4');
  await page.keyboard.press('Enter');
  await page.keyboard.type('2');
  await page.keyboard.press('Enter');
  await page.keyboard.type('=SUM(A1:A2)');
  await page.keyboard.press('Enter');
  expect(await texts(page)).toEqual(['4', '2', '6']);

  // While writing a formula, clicking a cell inserts its address.
  await page.mouse.click(710, 322);
  await page.keyboard.type('=');
  await page.mouse.click(570, 322);
  await page.keyboard.type('*10');
  await page.keyboard.press('Enter');
  expect(await texts(page)).toContain('40');

  await page.mouse.move(640, 297);
  await page.getByRole('button', { name: 'Insert column at position 2' }).click();
  expect((await table(page)).table.columns).toHaveLength(4);
  expect(await texts(page)).toContain('40');

  await page.mouse.click(570, 322);
  await page.getByRole('button', { name: 'Row 1 options' }).click();
  await page.getByRole('menuitem', { name: 'Add row below' }).click();
  expect((await table(page)).table.rows).toHaveLength(4);

  await page.mouse.move(850, 322);
  await page.mouse.down();
  await page.mouse.move(990, 366, { steps: 4 });
  await page.mouse.up();
  await page.mouse.click(850, 322, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Merge cells', exact: true }).click();
  expect((await table(page)).table.merges).toHaveLength(1);

  // Dragging the line between the first two columns resizes the first.
  await page.mouse.move(640, 450);
  await page.mouse.down();
  await page.mouse.move(690, 450, { steps: 4 });
  await page.mouse.up();
  expect((await table(page)).table.columns[0].size).toBeCloseTo(190, 0);

  await page.reload();
  expect((await table(page)).table.columns).toHaveLength(4);
  // Formula inputs are restored, so results still update after a reload.
  const formulas = (await savedElements(page)).flatMap((element: { cell?: { input: string } }) => element.cell ? [element.cell.input] : []);
  expect(formulas).toHaveLength(2);
});

test('a number block and a table reference each other', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await insertTable(page, 500, 300);
  await page.mouse.click(570, 322);
  await page.keyboard.type('5');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');

  await page.keyboard.press('Escape');
  await page.keyboard.press('t');
  await page.mouse.click(500, 560);
  await page.keyboard.type('[=table_1.A1*3]');
  await page.mouse.click(1100, 700);
  expect(await texts(page)).toContain('15');

  await page.mouse.click(710, 322);
  await page.mouse.click(710, 322);
  await page.keyboard.type('=table_1.A1+1');
  await page.keyboard.press('Enter');
  expect(await texts(page)).toContain('6');
});

function paste(page: Page, value: string) {
  return page.evaluate(text => {
    const data = new DataTransfer();
    data.setData('text/plain', text);
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: data });
    document.dispatchEvent(event);
    return event.defaultPrevented;
  }, value);
}

test('a sparse 1,024 by 1,024 table supports undo, recalculation and reopening', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await insertTable(page, 500, 300);
  await page.mouse.click(570, 322);
  const sparse = '5' + '\n'.repeat(1023) + '\t'.repeat(1023) + '=A1*2';
  expect(await paste(page, sparse)).toBe(true);
  expect((await table(page)).table.rows).toHaveLength(1024);
  expect((await table(page)).table.columns).toHaveLength(1024);
  expect(await texts(page)).toEqual(['5', '10']);

  await page.keyboard.press('ControlOrMeta+z');
  expect((await table(page)).table.rows).toHaveLength(3);
  expect((await table(page)).table.columns).toHaveLength(3);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  expect(await texts(page)).toEqual(['5', '10']);
  await page.reload();
  await page.mouse.click(570, 322);
  expect(await paste(page, '7')).toBe(true);
  expect(await texts(page)).toEqual(['7', '14']);

  const download = page.waitForEvent('download');
  await page.keyboard.press('ControlOrMeta+s');
  const native = await download;
  await page.locator('#open-file').setInputFiles({
    name: native.suggestedFilename(), mimeType: 'application/json', buffer: await readFile((await native.path())!),
  });
  await expect(page.locator('#toast')).toHaveText('Project opened.');
  expect((await table(page)).table.rows).toHaveLength(1024);
  expect((await table(page)).table.columns).toHaveLength(1024);
  expect(await texts(page)).toEqual(['7', '14']);
});

test('oversized pastes leave the table and its undo history untouched', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await insertTable(page, 500, 300);
  await page.mouse.click(570, 322);
  expect(await paste(page, 'original')).toBe(true);
  const before = await savedElements(page);
  const toast = page.locator('#toast');

  expect(await paste(page, 'x' + '\n'.repeat(1024) + 'y')).toBe(true);
  await expect(toast).toHaveText('Paste would extend past the 1024-row limit.');
  expect(await paste(page, 'x' + '\t'.repeat(1024) + 'y')).toBe(true);
  await expect(toast).toHaveText('Paste would extend past the 1024-column limit.');
  expect(await paste(page, ('x\t'.repeat(100) + 'x\n').repeat(100))).toBe(true);
  await expect(toast).toHaveText('Paste up to 10,000 non-empty cells at a time.');
  expect(await paste(page, 'x'.repeat(10001))).toBe(true);
  await expect(toast).toHaveText('A pasted cell exceeds the 10,000-character limit.');

  await page.mouse.click(710, 322);
  expect(await paste(page, 'x' + '\t'.repeat(1023) + 'y')).toBe(true);
  await expect(toast).toHaveText('Paste would extend past the 1024-column limit.');
  expect(await savedElements(page)).toEqual(before);
  await page.keyboard.press('ControlOrMeta+z');
  expect(await texts(page)).toEqual([]);
  expect((await table(page)).table.columns).toHaveLength(3);

  await page.evaluate(text => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true, value: { readText: async () => text },
    });
  }, 'x' + '\n'.repeat(1024) + '\ty');
  await page.mouse.click(1100, 650, { button: 'right' });
  await page.getByRole('menuitem', { name: /^Paste\b/ }).first().click();
  await expect(toast).toHaveText('Paste would extend past the 1024-row limit.');
  expect((await savedElements(page)).map((element: { type: string }) => element.type)).toEqual(['table']);
});

test('a formula reads a table on another page and follows its changes', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await insertTable(page, 500, 250);
  await page.mouse.click(570, 272);
  await page.keyboard.type('4');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Toggle pages and layers' }).click();
  await page.getByRole('button', { name: 'Add page' }).click();
  await page.getByRole('navigation', { name: 'Drawing tools' }).getByRole('button', { name: 'Table', exact: true }).click();
  await page.mouse.click(500, 250);
  await page.mouse.click(570, 272);
  await page.keyboard.type("='Page 1'!table_1.A1*2");
  await page.keyboard.press('Enter');
  await expect.poll(() => texts(page)).toEqual(['8']);
  await page.locator('.page-select', { hasText: 'Page 1' }).click();
  await page.locator('[data-layer-key] .layer-name', { hasText: 'table_1' }).click();
  const name = page.getByRole('textbox', { name: 'Layer name', exact: true });
  await name.fill('sales');
  await name.press('Enter');
  await expect(page.getByRole('button', { name: 'Select component: sales', exact: true })).toBeVisible();
  expect((await table(page)).table.name).toBe('sales');
  await page.mouse.click(570, 272);
  await page.keyboard.type('10');
  await page.keyboard.press('Enter');
  await page.locator('.page-select', { hasText: 'Page 2' }).click();
  await expect.poll(() => texts(page)).toEqual(['20']);
  expect((await savedElements(page)).find((element: { cell?: object }) => element.cell).cell.input).toBe("='Page 1'!sales.A1*2");
  await page.reload();
  await expect.poll(() => texts(page)).toEqual(['20']);
});
