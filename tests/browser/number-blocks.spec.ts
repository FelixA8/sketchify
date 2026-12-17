import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { setTimeout } from 'node:timers/promises';
import { blankPage } from '../../src/whiteboard/project';
import { FORMULA_LIMIT } from '../../src/formulas';
import { seedStorage, waitForInitialSave } from './storage';

const canvas = (page: Page) => page.locator('#canvas');
const editor = (page: Page) => page.locator('#text-editor');
const result = (page: Page, name: string) => page.getByRole('status', { name: name + ' result' });
const formulaDetails = (page: Page) => page.locator('.formula-source dd');
const layer = (page: Page, name: string) => page.getByRole('button', { name: 'Select and locate ' + name + ' on canvas', exact: true });
const header = (page: Page, name: string) => page.getByRole('button', { name: 'Select component: ' + name, exact: true });
const componentName = (page: Page) => page.getByRole('textbox', { name: 'Component name', exact: true });
const undo = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true }).click();
const redo = (page: Page) => page.getByRole('button', { name: 'Redo', exact: true }).click();

async function ready(page: Page, theme = 'light') {
  await seedStorage(page, { elements: [], local: { theme } });
  await page.goto('/editor');
  await waitForInitialSave(page);
}
async function drawRectangle(page: Page, x: number, y: number) {
  await page.getByRole('button', { name: 'Rectangle', exact: true }).click();
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 184, y + 82, { steps: 3 });
  await page.mouse.up();
}
async function openBody(page: Page) {
  await canvas(page).focus();
  await page.keyboard.press('Enter');
  await expect(editor(page)).toBeFocused();
}
async function input(page: Page, text: string) {
  await editor(page).fill(text);
  await editor(page).press(text.startsWith('=') ? 'Enter' : 'ControlOrMeta+Enter');
  await expect(editor(page)).toBeHidden();
}
async function nameItem(page: Page, name: string) {
  await canvas(page).press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Set component name', exact: true }).click();
  const field = componentName(page);
  await field.fill(name);
  await field.press('Enter');
}
async function renameRectangle(page: Page, from: string, to: string) {
  await header(page, from).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Set component name', exact: true }).click();
  const field = componentName(page);
  await field.fill(to);
  await field.press('Enter');
  await expect(header(page, to)).toBeVisible();
}
async function addRectangle(page: Page, x: number, y: number, text: string, name?: string) {
  await drawRectangle(page, x, y);
  await openBody(page);
  await input(page, text);
  if (name) await nameItem(page, name);
}
async function openLegacyForecast(page: Page, theme = 'light') {
  const elements = JSON.parse(await readFile(new URL('../fixtures/legacy-funnel-forecast.json', import.meta.url), 'utf8'));
  const forecast = { ...blankPage('Funnel forecast'), elements, pan: { x: 460, y: 150 } };
  await seedStorage(page, {
    elements,
    local: { theme, sidebar: true },
    project: { type: 'sketchify', version: 1, projectId: 'legacy-forecast', name: 'Forecast', activePageId: forecast.id, pages: [forecast] },
  });
  await page.goto('/editor');
  await expect(page.getByRole('button', { name: 'Add page', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add funnel forecast' })).toHaveCount(0);
}
async function savedPage(page: Page) {
  await expect(page.locator('#save-state')).toHaveText('Saved on this device');
  return page.evaluate(() => {
    const project = JSON.parse(localStorage.getItem('sketchify.scene.v1')!).project;
    const activePage = project.pages.find((entry: { id: string }) => entry.id === project.activePageId);
    return (activePage ?? project.pages[0]).elements;
  });
}

test('Layers and the component menu rename the same formula and preserve references', async ({ page, browserName }, testInfo) => {
  const source = { id: 'price', type: 'rectangle', x: 370, y: 245, width: 165, height: 82, numberBlock: { name: 'price', input: '12', references: [] } };
  const total = {
    id: 'total', type: 'rectangle', x: 620, y: 245, width: 165, height: 82,
    numberBlock: { name: 'total', input: '=price*2', references: [{ start: 1, end: 6, targetId: 'price' }] },
  };
  const sales = { ...blankPage('Sales'), elements: [source, total], layers: { 'e:price': { name: 'Legacy price label' } } };
  await seedStorage(page, {
    elements: sales.elements, local: { sidebar: true },
    project: { type: 'sketchify', version: 1, name: 'Sales', activePageId: sales.id, pages: [sales] },
  });
  await page.goto('/editor');
  await waitForInitialSave(page);
  const layerName = page.locator('[data-layer-key="e:price"] > .layer-row > .layer-name');
  const layerInput = page.getByRole('textbox', { name: 'Layer name', exact: true });
  await expect(layerName).toHaveText('price');
  await expect(header(page, 'price')).toBeVisible();
  await layerName.click({ button: 'right' });
  await page.locator('#workspace').getByRole('button', { name: 'Set component name', exact: true }).click();
  await layerInput.fill('TOTAL');
  await layerInput.press('Enter');
  await expect(layerInput).toBeFocused();
  await expect(layerInput).toHaveAttribute('aria-invalid', 'true');
  await layerInput.fill('unit_price');
  await layerInput.press('Enter');
  await expect(layerName).toHaveText('unit_price');
  await expect(header(page, 'unit_price')).toBeVisible();

  await header(page, 'unit_price').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Set component name', exact: true }).click();
  await expect(componentName(page)).toHaveValue('unit_price');
  if (browserName === 'chromium') await page.screenshot({ path: testInfo.outputPath('component-name-desktop-light.png') });
  await componentName(page).fill('sale price');
  await componentName(page).press('Enter');
  await expect(componentName(page)).toHaveAttribute('aria-invalid', 'true');
  await expect(componentName(page)).toHaveAccessibleDescription('Start the formula name with a letter. Use letters, digits, or underscores.');
  const alert = page.getByRole('dialog', { name: 'Set component name' }).getByRole('alert');
  await expect(alert).toHaveCSS('font-size', '11px');
  if (browserName === 'chromium') await page.screenshot({ path: testInfo.outputPath('component-name-error-desktop-light.png') });
  await componentName(page).fill('sale_price');
  await expect(alert).toBeHidden();
  await componentName(page).press('Enter');
  await expect(layerName).toHaveText('sale_price');
  const properties = page.getByRole('region', { name: 'Shape properties' });
  await expect(properties.getByText(/formula name/i)).toHaveCount(0);
  await undo(page);
  await expect(layerName).toHaveText('unit_price');
  await redo(page);
  await expect(layerName).toHaveText('sale_price');
  await savedPage(page);
  await page.reload();
  await expect(layerName).toHaveText('sale_price');
  await expect(header(page, 'sale_price')).toBeVisible();
  await page.mouse.click(640, 275);
  await expect(result(page, 'total')).toHaveText('24');
  await expect(formulaDetails(page)).toHaveText('=sale_price*2');
});

test('inline formulas pair brackets, pick canvas values, and keep independent result formats', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await ready(page);
  await addRectangle(page, 315, 225, '12', 'valueA');
  await addRectangle(page, 555, 225, '25', 'valueB');
  await page.getByRole('button', { name: 'Text', exact: true }).click();
  await page.mouse.click(325, 430);
  await editor(page).pressSequentially('This is [=');
  await expect(editor(page)).toHaveText('This is [=]');
  await expect(page.getByRole('textbox', { name: 'Edit formula' })).toBeFocused();
  await page.mouse.click(405, 270);
  await editor(page).pressSequentially('*');
  await page.mouse.click(645, 270);
  await expect(editor(page)).toHaveText('This is [=valueA*valueB]');

  const panel = page.locator('#formula-suggestions');
  await panel.getByText('Format result', { exact: true }).click();
  await panel.getByRole('combobox', { name: 'Format', exact: true }).selectOption('USD');
  await editor(page).pressSequentially(']. Rate [=3%');
  await expect(editor(page)).toHaveText('This is [=valueA*valueB]. Rate [=3%]');
  await panel.getByText('Format result', { exact: true }).click();
  await panel.getByRole('combobox', { name: 'Format', exact: true }).selectOption('percent');
  await panel.getByRole('combobox', { name: 'Decimal places' }).selectOption('1');
  await panel.getByRole('button', { name: 'Done' }).click();

  const label = async () => (await savedPage(page)).find((element: { formulaText?: object }) => element.formulaText);
  await expect.poll(async () => (await label())?.text).toBe('This is $300.00. Rate 3.0%');
  await expect(editor(page)).toBeHidden();
  await expect(formulaDetails(page)).toHaveText(['[=valueA*valueB]', '[=3%]']);
  await page.mouse.click(645, 270);
  await openBody(page);
  await input(page, '30');
  await expect.poll(async () => (await label())?.text).toBe('This is $360.00. Rate 3.0%');
  await undo(page);
  await expect.poll(async () => (await label())?.text).toBe('This is $300.00. Rate 3.0%');
  await redo(page);
  await expect.poll(async () => (await label())?.text).toBe('This is $360.00. Rate 3.0%');
  await page.reload();
  await waitForInitialSave(page);
  await renameRectangle(page, 'valueA', 'rate_per_item');
  await page.mouse.click(343, 442);
  await expect(formulaDetails(page)).toHaveText(['[=rate_per_item*valueB]', '[=3%]']);
  await page.mouse.dblclick(343, 442);
  await expect(editor(page)).toHaveText('This is [=rate_per_item*valueB]. Rate [=3%]');
  await input(page, 'A plain label');
  await expect.poll(async () => (await savedPage(page)).find((element: { text: string }) => element.text === 'A plain label'))
    .toMatchObject({ text: 'A plain label' });
  expect(await label()).toBeUndefined();
  await expect(formulaDetails(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a shape with a single bracketed formula can feed another formula', async ({ page }) => {
  await ready(page);
  await addRectangle(page, 305, 220, '[=1*4*9]');
  await expect(result(page, 'A1')).toHaveText('36');
  await addRectangle(page, 565, 220, '=A1*3');
  await expect(result(page, 'A2')).toHaveText('108');
  await page.mouse.click(305, 260);
  await openBody(page);
  await expect(editor(page)).toHaveText('[=1*4*9]');
  const body = (await savedPage(page)).find((element: { text: string }) => element.text === '36');
  await expect(editor(page)).toHaveCSS('font-size', `${body.fontSize}px`);
  await expect(page.locator('#formula-suggestions')).toBeVisible();
  await input(page, '[=2*4*9]');
  await page.mouse.click(565, 260);
  await expect(result(page, 'A2')).toHaveText('216');
  await undo(page);
  await page.mouse.click(565, 260);
  await expect(result(page, 'A2')).toHaveText('108');
  await redo(page);
  await page.reload();
  await waitForInitialSave(page);
  await page.mouse.click(565, 260);
  await expect(result(page, 'A2')).toHaveText('216');
});

test('reopening a formatted rectangle formula preserves its editable expression and format', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await ready(page);
  await addRectangle(page, 315, 225, '12', 'unit_price');
  await addRectangle(page, 555, 225, '=unit_price*3');
  await openBody(page);
  const panel = page.locator('#formula-suggestions');
  await panel.getByText('Format result', { exact: true }).click();
  await panel.getByRole('combobox', { name: 'Format', exact: true }).selectOption('USD');
  await panel.getByRole('button', { name: 'Done' }).click();
  await expect(result(page, 'A1')).toHaveText('$36.00');

  await page.reload();
  await waitForInitialSave(page);
  await page.mouse.click(645, 265);
  await canvas(page).focus();
  await page.keyboard.press('Enter');
  expect(errors).toEqual([]);
  await expect(editor(page)).toBeFocused();
  await expect(editor(page)).toHaveText('=unit_price*3');
  await input(page, '=unit_price*4');
  await expect(result(page, 'A1')).toHaveText('$48.00');

  await renameRectangle(page, 'A1', 'total');
  await drawRectangle(page, 555, 395);
  await openBody(page);
  await input(page, '=total*2');
  await expect(result(page, 'A1')).toHaveText('96');
  expect(errors).toEqual([]);
});

for (const theme of ['light', 'dark']) {
  for (const mobile of [false, true]) {
    test(`inline formula formatting fits ${mobile ? 'mobile' : 'desktop'} in ${theme}`, async ({ browser, browserName }, testInfo) => {
      const viewport = mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 };
      const context = await browser.newContext({ viewport, hasTouch: mobile });
      try {
        const page = await context.newPage();
        await seedStorage(page, { local: { theme }, elements: [{
          id: 'unit-price', type: 'text', x: mobile ? 64 : 365, y: 240, text: '12',
          numberBlock: { name: 'unit_price', input: '12', inline: true, references: [] },
        }] });
        await page.goto('/editor');
        await waitForInitialSave(page);
        const tool = page.getByRole('button', { name: 'Text', exact: true });
        const position = { x: mobile ? 65 : 365, y: 440 };
        if (mobile) { await tool.tap(); await canvas(page).tap({ position }); }
        else { await tool.click(); await canvas(page).click({ position }); }
        await editor(page).pressSequentially('Revenue ');
        const plainBounds = (await editor(page).boundingBox())!;
        const plainFontSize = await editor(page).evaluate(node => getComputedStyle(node).fontSize);
        await editor(page).pressSequentially('[=');
        const formulaBounds = (await editor(page).boundingBox())!;
        expect(formulaBounds.x).toBeCloseTo(plainBounds.x);
        expect(formulaBounds.y).toBeCloseTo(plainBounds.y);
        expect(formulaBounds.width).toBeLessThan(plainBounds.width + 65);
        await expect(editor(page)).toHaveCSS('font-size', plainFontSize);
        await expect(editor(page)).toHaveCSS('border-top-width', '0px');
        await expect(editor(page)).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
        const collapsed = (await page.locator('#formula-suggestions').boundingBox())!;
        expect(collapsed.width).toBeLessThanOrEqual(220);
        expect(collapsed.height).toBeLessThanOrEqual(mobile ? 100 : 65);
        const option = page.getByRole('option', { name: 'unit_price', exact: true });
        if (mobile) await option.tap();
        else { await editor(page).press('ArrowDown'); await editor(page).press('Enter'); }
        await editor(page).pressSequentially('*25');
        await expect(editor(page)).toHaveText('Revenue [=unit_price*25]');

        const panel = page.locator('#formula-suggestions'), disclosure = panel.getByText('Format result', { exact: true });
        if (mobile) await disclosure.tap(); else await disclosure.click();
        const format = panel.getByRole('combobox', { name: 'Format', exact: true });
        await format.selectOption('USD');
        const bounds = (await panel.boundingBox())!;
        expect(bounds.x).toBeGreaterThanOrEqual(9);
        expect(bounds.x + bounds.width).toBeLessThanOrEqual(viewport.width);
        expect(bounds.y + bounds.height).toBeLessThanOrEqual(viewport.height);
        if (mobile) {
          expect(bounds.y + bounds.height).toBeLessThan((await page.locator('#toolbar').boundingBox())!.y);
          expect((await format.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        }
        if (browserName === 'chromium') await page.screenshot({ path: testInfo.outputPath(`inline-formula-${mobile ? 'mobile' : 'desktop'}-${theme}.png`) });
        const done = panel.getByRole('button', { name: 'Done' });
        if (mobile) await done.tap(); else await done.click();
        await expect.poll(async () => (await savedPage(page)).find((item: { formulaText?: object }) => item.formulaText)?.text).toBe('Revenue $300.00');
      } finally { await context.close(); }
    });
  }
}

test('a formula grows past its shape at the canvas text size and shrinks again', async ({ page, browserName }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 850 });
  await seedStorage(page, { elements: [
    { id: 'total', type: 'rectangle', x: 510, y: 730, width: 210, height: 100,
      numberBlock: { name: 'total', input: '=12*5', inline: true, references: [] } },
    { id: 'body', type: 'text', containerId: 'total', text: '60', fontSize: 48, fontFamily: 2, textAlign: 'center', verticalAlign: 'middle' },
  ] });
  await page.goto('/editor');
  await waitForInitialSave(page);
  await page.mouse.dblclick(615, 773);
  await expect(editor(page)).toHaveText('=12*5');
  await expect(editor(page)).toHaveCSS('font-size', '48px');
  await expect(editor(page)).toHaveCSS('text-align', 'center');
  await expect(editor(page)).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  const bounds = (await editor(page).boundingBox())!;
  expect(bounds.x).toBeGreaterThan(510);
  expect(bounds.x + bounds.width).toBeLessThan(720);
  expect(bounds.y).toBeGreaterThan(730);

  await editor(page).press('End');
  await editor(page).pressSequentially('+123456789');
  await expect(editor(page)).toHaveText('=12*5+123456789');
  await expect(editor(page)).toHaveCSS('font-size', '48px');
  const grown = (await editor(page).boundingBox())!;
  expect(grown.x).toBe(bounds.x);
  expect(grown.y).toBe(bounds.y);
  expect(grown.height).toBe(bounds.height);
  expect(grown.x + grown.width).toBeGreaterThan(720);
  await expect(editor(page)).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  expect(await editor(page).evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
  if (browserName === 'chromium') await page.screenshot({ path: testInfo.outputPath('formula-expanded-desktop.png') });

  await editor(page).fill('=12*6');
  expect((await editor(page).boundingBox())!.width).toBeCloseTo(bounds.width);
  await expect(editor(page)).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  const panel = page.locator('#formula-suggestions');
  await panel.getByRole('button', { name: 'Format result' }).click();
  const dropdown = (await panel.boundingBox())!;
  expect(dropdown.y + dropdown.height).toBeLessThan(bounds.y);

  await editor(page).press('Enter');
  await expect(editor(page)).toBeHidden();
  const edited = await savedPage(page);
  expect(edited.find((element: { id: string }) => element.id === 'body')).toMatchObject({ text: '72', fontSize: 48 });
  expect(edited.find((element: { id: string }) => element.id === 'total')).toMatchObject({ width: 210, height: 100 });
  await undo(page);
  expect((await savedPage(page)).find((element: { id: string }) => element.id === 'body').text).toBe('60');
  await redo(page);
  await savedPage(page);
  await page.reload();
  await page.mouse.dblclick(615, 773);
  await expect(editor(page)).toHaveText('=12*6');
  await expect(editor(page)).toHaveCSS('font-size', '48px');
});

test('a named rectangle becomes a formula input when its body gets a value', async ({ page }) => {
  await ready(page);
  await drawRectangle(page, 320, 245);
  await expect(page.getByRole('button', { name: /^(Add|Edit) value$/ })).toHaveCount(0);
  await nameItem(page, 'numberofcustomer');
  await openBody(page);
  await input(page, '8');
  await expect(header(page, 'numberofcustomer')).toBeVisible();
  await expect(result(page, 'numberofcustomer')).toHaveText('8');
  await addRectangle(page, 550, 245, '=numberofcustomer*2');
  await expect(result(page, 'A1')).toHaveText('16');

  await page.mouse.click(320, 285);
  await openBody(page);
  await input(page, '=4+6');
  await expect(result(page, 'numberofcustomer')).toHaveText('10');
  const elements = await savedPage(page);
  const shape = elements.find((element: { numberBlock?: { name: string } }) => element.numberBlock?.name === 'numberofcustomer');
  expect(elements.filter((element: { containerId: string }) => element.containerId === shape.id).map((element: { text: string }) => element.text)).toEqual(['10']);
  expect(elements.find((element: { numberBlock?: { name: string } }) => element.numberBlock?.name === 'A1').numberBlock.input).toBe('=numberofcustomer*2');

  await undo(page);
  await page.mouse.click(320, 285);
  await expect(result(page, 'numberofcustomer')).toHaveText('8');
  await redo(page);
  await page.mouse.click(320, 285);
  await expect(result(page, 'numberofcustomer')).toHaveText('10');
  await openBody(page);
  await expect(editor(page)).toHaveText('=4+6');
});

test('Duplicate continues the formula name sequence through undo, redo, and reload', async ({ page }) => {
  await ready(page);
  await addRectangle(page, 320, 245, '8', 'rate');
  await addRectangle(page, 550, 245, '12', 'rate_2');
  await page.mouse.click(350, 285);

  const duplicate = page.getByRole('button', { name: 'Duplicate selection', exact: true });
  await duplicate.click();
  await expect(result(page, 'rate_3')).toHaveText('8');
  await duplicate.click();
  await expect(result(page, 'rate_4')).toHaveText('8');

  await undo(page);
  await expect(header(page, 'rate_4')).toHaveCount(0);
  await redo(page);
  await expect(header(page, 'rate_4')).toBeVisible();
  await savedPage(page);
  await page.reload();
  for (const name of ['rate', 'rate_2', 'rate_3', 'rate_4']) await expect(header(page, name)).toBeVisible();
});

test('dragging a formula name moves its rectangle and keeps its rename menu', async ({ page }) => {
  await ready(page);
  await addRectangle(page, 350, 280, '9', 'formula_1');
  const label = header(page, 'formula_1');
  const name = componentName(page);
  const box = (await label.boundingBox())!;
  const x = Math.round(box.x + box.width / 2), y = Math.round(box.y + box.height / 2);
  const original = await savedPage(page);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 1, y + 1);
  await expect(label).toBeVisible();
  await expect(name).toBeHidden();
  await page.mouse.move(x + 160, y + 100, { steps: 5 });
  await page.mouse.up();
  await expect(name).toBeHidden();
  const moved = await savedPage(page);
  expect(moved.find((element: { type: string }) => element.type === 'rectangle')).toMatchObject({ x: 510, y: 380, numberBlock: { name: 'formula_1', input: '9' } });
  await undo(page);
  expect(await savedPage(page)).toEqual(original);
  await redo(page);
  expect(await savedPage(page)).toEqual(moved);
  await page.reload();
  await expect(label).toBeVisible();
  expect(await savedPage(page)).toEqual(moved);

  const next = (await label.boundingBox())!;
  await page.mouse.move(next.x + next.width / 2, next.y + next.height / 2);
  await page.mouse.down();
  await page.mouse.move(next.x + next.width / 2 + 80, next.y + next.height / 2 + 60);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(name).toBeHidden();
  expect(await savedPage(page)).toEqual(moved);
  await label.click();
  await expect(name).toBeHidden();
  await label.press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Set component name', exact: true }).click();
  await expect(name).toBeFocused();
});

test('a formula name supports a held drag and can be renamed from Layers on touch', async ({ browser, browserName }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  try {
    const page = await context.newPage();
    await seedStorage(page, { elements: [
      { id: 'phone-formula', type: 'rectangle', x: 70, y: 280, width: 120, height: 80, numberBlock: { name: 'formula_1', input: '9', references: [] } },
    ] });
    await page.goto('/editor');
    await waitForInitialSave(page);
    const label = header(page, 'formula_1');
    const name = componentName(page);

    if (browserName === 'chromium') {
      const box = (await label.boundingBox())!;
      const x = Math.round(box.x + box.width / 2), y = Math.round(box.y + box.height / 2);
      const touch = await context.newCDPSession(page);
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      await setTimeout(650);
      await expect(name).toBeHidden();
      await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + 70, y: y + 90 }] });
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await expect(name).toBeHidden();
      const moved = await savedPage(page);
      expect(moved.find((element: { type: string }) => element.type === 'rectangle')).toMatchObject({ x: 140, y: 370 });
    }

    await label.tap();
    await expect(name).toBeHidden();
    await page.getByRole('button', { name: 'Toggle pages and layers' }).tap();
    const layer = page.locator('[data-layer-key="e:phone-formula"] > .layer-row > .layer-name');
    await layer.tap();
    const layerName = page.getByRole('textbox', { name: 'Layer name', exact: true });
    await expect(layerName).toBeFocused();
    await layerName.fill('phone_value');
    await layerName.press('Enter');
    await expect(layer).toHaveText('phone_value');
  } finally {
    await context.close();
  }
});

test('standalone text and sticky notes use the same references as rectangles', async ({ page }) => {
  await ready(page);
  await page.getByRole('button', { name: 'Text', exact: true }).click();
  await page.mouse.click(340, 275);
  await input(page, '21');
  await nameItem(page, 'monthly_revenue');
  await expect(result(page, 'monthly_revenue')).toHaveText('21');
  await expect(header(page, 'monthly_revenue')).toHaveCount(0);

  await page.getByRole('button', { name: 'Sticky note', exact: true }).click();
  await page.mouse.click(590, 285);
  if (await editor(page).isHidden()) await openBody(page);
  await page.keyboard.type('=');
  await expect(editor(page)).toHaveAttribute('aria-label', 'Edit formula');
  await page.keyboard.type('monthly_revenue*2');
  await editor(page).press('Enter');
  await expect(result(page, 'A1')).toHaveText('42');
  await expect(header(page, 'A1')).toHaveCount(0);

  await addRectangle(page, 375, 515, '=A1+monthly_revenue');
  await expect(result(page, 'A2')).toHaveText('63');
  const elements = await savedPage(page);
  const note = elements.find((element: { type: string }) => element.type === 'stickynote');
  expect(elements.find((element: { containerId: string }) => element.containerId === note.id).text).toBe('42');
  await page.reload();
  await page.mouse.click(375, 560);
  await expect(result(page, 'A2')).toHaveText('63');
});

test('formula suggestions and canvas picking preserve the expression and references', async ({ page }) => {
  await ready(page);
  await addRectangle(page, 320, 235, '30', 'visitors');
  await addRectangle(page, 550, 235, '20', 'paying_customers');
  await drawRectangle(page, 420, 425);
  await openBody(page);
  await editor(page).fill('=pay');
  await expect(page.getByRole('option', { name: 'paying_customers', exact: true })).toBeVisible();
  await editor(page).press('ArrowDown');
  await editor(page).press('Enter');
  await expect(editor(page)).toHaveText('=paying_customers');
  await editor(page).press('ControlOrMeta+a');
  await page.mouse.click(320, 277);
  await expect(editor(page)).toHaveText('=visitors');
  await editor(page).press('Home');
  await page.mouse.click(320, 277);
  await page.keyboard.type('+5');
  await expect(editor(page)).toHaveText('=visitors+5');
  await editor(page).press('Enter');
  await expect(result(page, 'A1')).toHaveText('35');
  await expect(formulaDetails(page)).toHaveText('=visitors+5');
  await renameRectangle(page, 'visitors', 'forecast_input');
  await page.mouse.click(420, 466);
  await expect(formulaDetails(page)).toHaveText('=forecast_input+5');
  await openBody(page);
  await expect(editor(page)).toHaveText('=forecast_input+5');
  await editor(page).fill('=paying_customers*9');
  await editor(page).press('Escape');
  await expect(result(page, 'A1')).toHaveText('35');
  await undo(page);
  await expect(header(page, 'visitors')).toBeVisible();
});

test('clicking unnamed rectangles assigns unique names and saves them with the formula', async ({ page }) => {
  await ready(page);
  await addRectangle(page, 310, 220, '100', 'Rectangle');
  await addRectangle(page, 530, 220, '7');
  await addRectangle(page, 750, 220, '5');
  await drawRectangle(page, 450, 420);
  await openBody(page);
  await page.keyboard.type('=');
  await page.mouse.click(560, 245);
  await expect(editor(page)).toHaveText('=rectangle_2');
  await editor(page).press('Escape');
  await expect(header(page, 'rectangle_2')).toHaveCount(0);

  await openBody(page);
  await page.keyboard.type('=');
  await page.mouse.click(560, 245);
  await page.keyboard.type('+');
  await page.mouse.click(780, 245);
  await page.keyboard.type('+');
  await page.mouse.click(560, 245);
  await expect(editor(page)).toHaveText('=rectangle_2+rectangle_3+rectangle_2');
  await editor(page).press('Enter');
  await expect(result(page, 'A1')).toHaveText('19');
  await expect(header(page, 'rectangle_2')).toBeVisible();
  await expect(header(page, 'rectangle_3')).toBeVisible();

  await undo(page);
  for (const name of ['A1', 'rectangle_2', 'rectangle_3']) await expect(header(page, name)).toHaveCount(0);
  await redo(page);
  await savedPage(page);
  await page.reload();
  await page.mouse.click(450, 460);
  await expect(result(page, 'A1')).toHaveText('19');
});

test('plain multiline text and escaped equals stay editable as text', async ({ page }) => {
  await ready(page);
  await drawRectangle(page, 400, 255);
  await openBody(page);
  await page.keyboard.type('First line');
  await editor(page).press('Enter');
  await page.keyboard.type('Second line');
  await editor(page).press('ControlOrMeta+Enter');
  await openBody(page);
  await expect(editor(page)).toHaveAttribute('aria-label', 'Edit canvas text');
  await expect(editor(page)).toContainText('Second line');
  await input(page, "'=4+4");
  await expect(header(page, 'A1')).toHaveCount(0);
  await openBody(page);
  await expect(editor(page)).toHaveText('=4+4');
  await expect(editor(page)).toHaveAttribute('aria-label', 'Edit canvas text');
  await editor(page).press('Escape');
});

test('editing saved text with a literal equals sign or apostrophe preserves its original prefix', async ({ page }) => {
  await seedStorage(page, { elements: [
    { id: 'plain-equals', type: 'text', x: 380, y: 260, text: '=manual entry', fontSize: 24 },
    { id: 'plain-apostrophe', type: 'text', x: 380, y: 345, text: "'=manual entry", fontSize: 24 },
  ] });
  await page.goto('/editor');
  await waitForInitialSave(page);
  for (const [y, original] of [[270, '=manual entry'], [355, "'=manual entry"]] as const) {
    await page.mouse.dblclick(396, y);
    await expect(editor(page)).toHaveAttribute('aria-label', 'Edit canvas text');
    await expect(editor(page)).toHaveText(original);
    await editor(page).press('ControlOrMeta+Enter');
  }
  const elements = await savedPage(page);
  expect(elements.map((element: { text: string }) => element.text)).toEqual(['=manual entry', "'=manual entry"]);
  expect(elements.every((element: { numberBlock?: unknown }) => !element.numberBlock)).toBe(true);
});

test('long formulas, errors and recovery survive normal rectangle text editing', async ({ page }) => {
  await ready(page);
  await addRectangle(page, 320, 235, '20', 'baseline');
  await addRectangle(page, 550, 235, '=1/0');
  await expect(result(page, 'A1')).toHaveText(/zero/i);
  await expect(formulaDetails(page)).toHaveText('=1/0');
  await openBody(page);
  await input(page, '=SUM(');
  await expect(result(page, 'A1')).toHaveText(/invalid formula/i);

  const long = ('=baseline+' + ' '.repeat(FORMULA_LIMIT)) + '5';
  await openBody(page);
  await input(page, long);
  await expect(result(page, 'A1')).toHaveText('25');
  await savedPage(page);
  await page.reload();
  await page.mouse.click(550, 276);
  await expect(result(page, 'A1')).toHaveText('25');
  await openBody(page);
  expect((await editor(page).textContent())?.replaceAll('\u00a0', ' ')).toBe(long);
});

test('a saved forecast recalculates through body text and exports static and editable copies', async ({ page }) => {
  await openLegacyForecast(page);
  await layer(page, 'signup_rate').click();
  await openBody(page);
  await input(page, '4%');
  await layer(page, 'signups').click();
  await expect(result(page, 'signups')).toHaveText('400');
  await layer(page, 'paying_customers').click();
  await expect(result(page, 'paying_customers')).toHaveText('40');
  await layer(page, 'new_monthly_revenue').click();
  await expect(result(page, 'new_monthly_revenue')).toHaveText('$1,000');

  await page.getByRole('button', { name: 'Main menu' }).click();
  await page.getByRole('button', { name: 'Export image', exact: true }).click();
  await page.getByRole('combobox', { name: /Include/ }).click();
  await page.getByRole('option', { name: 'Selected elements', exact: true }).click();
  let download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'SVG', exact: true }).click();
  const svg = await readFile((await (await download).path())!, 'utf8');
  expect(svg).toContain('$1,000');
  expect(svg).toContain('new_monthly_revenue');
  const [width, height] = (await page.locator('#export-dimensions').innerText()).match(/^([0-9]+) × ([0-9]+)/)!.slice(1).map(Number);
  download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'PNG', exact: true }).click();
  const png = await readFile((await (await download).path())!);
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([width, height]);
  download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save editable page (.excalidraw)' }).click();
  const exported = JSON.parse(await readFile((await (await download).path())!, 'utf8'));
  expect(exported.elements.filter((element: { type: string }) => element.type === 'text').map((element: { text: string }) => element.text).sort()).toEqual(['$1,000', 'new_monthly_revenue']);
  expect(exported.elements.every((element: { numberBlock?: unknown }) => !element.numberBlock)).toBe(true);
  await page.keyboard.press('Escape');

  download = page.waitForEvent('download');
  await canvas(page).focus();
  await page.keyboard.press('ControlOrMeta+s');
  const native = await download;
  await page.locator('#open-file').setInputFiles({
    name: native.suggestedFilename(), mimeType: 'application/json', buffer: await readFile((await native.path())!),
  });
  await expect(page.locator('#toast')).toHaveText('Project opened.');
  await layer(page, 'new_monthly_revenue').click();
  await expect(result(page, 'new_monthly_revenue')).toHaveText('$1,000');
  await openBody(page);
  await expect(editor(page)).toHaveText('=paying_customers*revenue_per_customer');
});

test('duplicating a page remaps references and undo restores a deleted input', async ({ page }) => {
  await openLegacyForecast(page);
  await page.getByRole('button', { name: 'Page actions for Funnel forecast', exact: true }).click();
  await page.getByRole('button', { name: 'Duplicate', exact: true }).filter({ visible: true }).click();
  await expect(page.getByRole('button', { name: 'Funnel forecast copy', exact: true })).toHaveAttribute('aria-current', 'page');
  await layer(page, 'signup_rate').click();
  await openBody(page);
  await input(page, '5%');
  await layer(page, 'new_monthly_revenue').click();
  await expect(result(page, 'new_monthly_revenue')).toHaveText('$1,250');
  await page.getByRole('button', { name: 'Funnel forecast', exact: true }).click();
  await layer(page, 'new_monthly_revenue').click();
  await expect(result(page, 'new_monthly_revenue')).toHaveText('$750');
  await layer(page, 'signup_rate').hover();
  await page.getByRole('button', { name: 'Hide signup_rate', exact: true }).click();
  await layer(page, 'signups').click();
  await expect(formulaDetails(page)).toHaveText('=visitors*signup_rate');
  await expect(page.getByRole('list', { name: 'Reference status' })).toHaveText('signup_rate (hidden)');
  await page.getByRole('button', { name: 'Select signup_rate', exact: true }).hover();
  await page.getByRole('button', { name: 'Show signup_rate', exact: true }).click();
  await layer(page, 'signup_rate').click();
  await canvas(page).focus();
  await page.keyboard.press('Delete');
  await layer(page, 'signups').click();
  await expect(result(page, 'signups')).toContainText('Missing reference (signup_rate)');
  await expect(result(page, 'signups')).toHaveCSS('font-size', '11px');
  await expect(result(page, 'signups')).toHaveCSS('border-top-width', '1px');
  await expect(formulaDetails(page)).toHaveText('=visitors*signup_rate');
  await expect(page.getByRole('list', { name: 'Reference status' })).toHaveText('signup_rate (missing)');
  await undo(page);
  await layer(page, 'signups').click();
  await expect(result(page, 'signups')).toHaveText('300');
  await expect(result(page, 'signups')).toHaveCSS('font-size', '13px');
});

for (const theme of ['light', 'dark']) {
  test(`formula canvas and editing fit desktop in ${theme}`, async ({ page, browserName }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openLegacyForecast(page, theme);
    await layer(page, 'new_monthly_revenue').click();
    await expect(result(page, 'new_monthly_revenue')).toHaveText('$750');
    if (browserName === 'chromium') await page.screenshot({ path: testInfo.outputPath(`formulas-desktop-${theme}.png`) });
  });

  test(`touch can pick a formula reference on mobile in ${theme}`, async ({ browser, browserName }, testInfo) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
    try {
      const page = await context.newPage();
      await ready(page, theme);
      await addRectangle(page, 30, 370, '=20+10');
      await drawRectangle(page, 100, 540);
      await openBody(page);
      await editor(page).fill('=A');
      await expect(page.getByRole('option', { name: 'A1', exact: true })).toBeVisible();
      const suggestionBounds = (await page.locator('#formula-suggestions').boundingBox())!;
      expect(suggestionBounds.x).toBeGreaterThanOrEqual(9);
      expect(suggestionBounds.width + suggestionBounds.x).toBeLessThanOrEqual(381);
      expect((await page.getByRole('button', { name: 'Done', exact: true }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await page.getByRole('option', { name: 'A1', exact: true }).tap();
      await expect(editor(page)).toHaveText('=A1');
      await editor(page).fill('=');
      await canvas(page).tap({ position: { x: 31, y: 411 } });
      await expect(editor(page)).toHaveText('=A1');
      const bounds = await editor(page).boundingBox();
      expect(bounds!.width + bounds!.x).toBeLessThanOrEqual(390);
      const fontSize = await editor(page).evaluate(node => getComputedStyle(node).fontSize);
      await editor(page).fill('=A1+12345678');
      const expanded = (await editor(page).boundingBox())!;
      expect(expanded.width).toBeGreaterThan(bounds!.width);
      expect(expanded.x + expanded.width).toBeLessThanOrEqual(390);
      await expect(editor(page)).toHaveCSS('font-size', fontSize);
      if (browserName === 'chromium') await page.screenshot({ path: testInfo.outputPath(`formulas-mobile-${theme}.png`) });
      await editor(page).fill('=A1+' + '1'.repeat(30));
      const capped = (await editor(page).boundingBox())!;
      expect(capped.x + capped.width).toBeLessThanOrEqual(390);
      expect(await editor(page).evaluate(node => node.scrollWidth)).toBeGreaterThan(capped.width);
      const expression = '=SUM(A1,' + '0,'.repeat(20) + '0)';
      await editor(page).fill(expression);
      await page.getByRole('button', { name: 'Done', exact: true }).tap();
      await expect(editor(page)).toBeHidden();
      const elements = await savedPage(page);
      const shape = elements.find((element: { numberBlock?: { name: string } }) => element.numberBlock?.name === 'A2');
      expect(elements.find((element: { containerId: string }) => element.containerId === shape.id).text).toBe('30');
      await page.getByRole('button', { name: 'Toggle style panel' }).tap();
      await expect(formulaDetails(page)).toHaveText(expression);
      const wrapped = await formulaDetails(page).evaluate(node => ({ width: node.clientWidth, scrollWidth: node.scrollWidth, height: node.clientHeight, line: parseFloat(getComputedStyle(node).lineHeight) }));
      expect(wrapped.scrollWidth).toBe(wrapped.width);
      expect(wrapped.height).toBeGreaterThan(wrapped.line);
      if (browserName === 'chromium') await page.screenshot({ path: testInfo.outputPath(`formula-details-mobile-${theme}.png`) });
    } finally {
      await context.close();
    }
  });
}

test('tapping the canvas with the sticky note tool opens its formula editor on touch', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  try {
    const page = await context.newPage();
    await ready(page);
    await page.getByRole('button', { name: 'Sticky note', exact: true }).tap();
    await canvas(page).tap({ position: { x: 65, y: 310 } });
    await expect(editor(page)).toBeFocused();
    await editor(page).fill('=4+4');
    await page.getByRole('button', { name: 'Done', exact: true }).tap();
    await expect(editor(page)).toBeHidden();
    const elements = await savedPage(page);
    const note = elements.find((element: { type: string }) => element.type === 'stickynote');
    expect(elements.find((element: { containerId: string }) => element.containerId === note.id).text).toBe('8');
  } finally {
    await context.close();
  }
});
