import { expect, test, type Locator } from '@playwright/test';

const landingPath = '/online-whiteboard';

async function canvasPixels(canvas: Locator) {
  return canvas.evaluate(async node => {
    const canvas = node as HTMLCanvasElement;
    await document.fonts.ready;
    await new Promise(requestAnimationFrame);
    const pixels = new Uint32Array(canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data.buffer);
    return pixels.reduce((hash, pixel) => Math.imul(hash ^ pixel, 16777619), 2166136261);
  });
}

test('exports the landing content and keeps the editor out of search', async ({ request }) => {
  const landing = await request.get(landingPath);
  expect(landing.ok()).toBe(true);
  const html = await landing.text();
  expect(html).toContain('<title>Online Whiteboard for Hand-Drawn Diagrams | Sketchify</title>');
  expect(html).toContain('<meta name="robots" content="index, follow"');
  expect(html).toContain('An online whiteboard for');
  expect(html).toContain('Your drawings stay in your browser');

  const editor = await request.get('/');
  expect(editor.ok()).toBe(true);
  expect(await editor.text()).toContain('<meta name="robots" content="noindex, follow"');

  const robots = await request.get('/robots.txt');
  expect(robots.ok()).toBe(true);
  const directives = await robots.text();
  expect(directives).toContain('Allow: /');

  const sitemap = await request.get('/sitemap.xml');
  expect(sitemap.ok()).toBe(true);
  expect(sitemap.headers()['content-type']).toContain('application/xml');
  const urls = [...(await sitemap.text()).matchAll(/<loc>(.*?)<\/loc>/g)].map(match => match[1]);
  const canonical = html.match(/<link rel="canonical" href="([^"]+)"/)?.[1];
  if (canonical) {
    expect(new URL(canonical).pathname).toBe(landingPath);
    expect(urls).toEqual([canonical]);
    expect(directives).toContain(`Sitemap: ${new URL('/sitemap.xml', canonical).href}`);
  } else {
    expect(urls).toEqual([]);
  }
});

test.describe('landing without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('shows the editor capture and a link to the full editor', async ({ page }) => {
    await page.goto(landingPath);
    await expect(page.getByRole('img', { name: /hand-drawn release flowchart/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Pen', exact: true })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Open whiteboard' }).first()).toHaveAttribute('href', '/');
  });
});

for (const [device, viewport] of [
  ['desktop', { width: 1440, height: 1000 }],
  ['mobile', { width: 390, height: 844 }],
] as const) {
  test(`landing fits ${device}, supports both themes, and opens the editor`, async ({ page, browserName }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewportSize(viewport);
    await page.goto(landingPath);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('An online whiteboard for hand-drawn diagrams');
    const canvas = page.getByLabel('Demo canvas', { exact: true });
    const themeButton = page.getByRole('button', { name: 'Switch to dark theme' });
    await expect(canvas).toHaveAttribute('data-ready', 'true');
    await expect(canvas).not.toBeFocused();
    await expect(page.getByRole('button', { name: 'Scroll page' })).toHaveAttribute('aria-pressed', 'true');
    const lightPixels = await canvasPixels(canvas);

    for (const theme of ['light', 'dark']) {
      if (theme === 'dark') {
        await themeButton.focus();
        await expect(themeButton).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(page.getByRole('button', { name: 'Switch to light theme' })).toBeFocused();
        await expect.poll(() => canvasPixels(canvas)).not.toBe(lightPixels);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
      await page.screenshot({ path: `artifacts/landing/${device}-${theme}-${browserName}.png`, fullPage: true });
    }

    await page.getByRole('link', { name: 'Drawing tools' }).click();
    await expect(page).toHaveURL(/#drawing-tools$/);
    await page.getByRole('link', { name: 'Saving and export' }).click();
    await expect(page).toHaveURL(/#saving$/);
    await page.getByRole('link', { name: 'Open whiteboard', exact: true }).last().click();
    await expect(page).toHaveURL('/');
    await expect(page.locator('#canvas')).toBeVisible();
    expect(errors).toEqual([]);
  });
}

test('draws with the mouse and keyboard, undoes and resets demo edits, and keeps saved work separate', async ({ page }) => {
  const saved = JSON.stringify({ elements: [{ id: 'existing-drawing', type: 'rectangle' }] });
  await page.addInitScript(value => {
    if (!localStorage.getItem('sketchify.scene.v1')) localStorage.setItem('sketchify.scene.v1', value);
  }, saved);
  await page.goto(landingPath);
  const canvas = page.getByLabel('Demo canvas', { exact: true });
  await canvas.scrollIntoViewIfNeeded();
  const original = await canvasPixels(canvas);
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  const reset = page.getByRole('button', { name: 'Reset demo' });
  await expect(undo).toBeDisabled();
  await page.getByRole('button', { name: 'Rectangle', exact: true }).click();
  await expect(canvas).toBeFocused();
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width * .22, box.y + box.height * .68);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * .38, box.y + box.height * .83, { steps: 6 });
  await page.mouse.up();
  await expect(undo).toBeEnabled();
  await expect.poll(() => canvasPixels(canvas)).not.toBe(original);
  const rectangle = await canvasPixels(canvas);

  await page.getByRole('button', { name: 'Arrow', exact: true }).click();
  await expect(canvas).toBeFocused();
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Space');
  await undo.focus();
  await expect.poll(() => canvasPixels(canvas)).not.toBe(rectangle);
  await undo.click();
  await expect.poll(() => canvasPixels(canvas)).toBe(rectangle);
  await reset.click();
  await expect.poll(() => canvasPixels(canvas)).toBe(original);
  await expect(undo).toBeDisabled();
  expect(await page.evaluate(() => localStorage.getItem('sketchify.scene.v1'))).toBe(saved);

  const scroll = page.getByRole('button', { name: 'Scroll page' });
  await scroll.click();
  await expect(scroll).toHaveAttribute('aria-pressed', 'true');
  await expect(canvas).toHaveAttribute('data-drawing', 'false');
});

test.describe('touch drawing', () => {
  test.use({ viewport: { width: 320, height: 740 }, hasTouch: true });

  test('the preview pen responds to a tap', async ({ page }) => {
    await page.goto(landingPath);
    const canvas = page.getByLabel('Demo canvas', { exact: true });
    await canvas.scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    expect(await canvas.evaluate(node => getComputedStyle(node).touchAction)).toContain('pan-y');
    await page.getByRole('button', { name: 'Pen', exact: true }).tap();
    await expect(canvas).toHaveCSS('touch-action', 'none');
    await canvas.scrollIntoViewIfNeeded();
    const original = await canvasPixels(canvas);
    const box = (await canvas.boundingBox())!;
    await page.touchscreen.tap(box.x + box.width * .5, box.y + box.height * .75);
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeEnabled();
    await expect.poll(() => canvasPixels(canvas)).not.toBe(original);
  });
});

test('the editor menu opens the landing and the return link restores the saved drawing', async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('sketchify.scene.v1')) {
      localStorage.setItem('sketchify.scene.v1', JSON.stringify({
        elements: [{ id: 'saved-rectangle', type: 'rectangle', x: 200, y: 200, width: 160, height: 80 }],
        local: { name: 'Release sketch', theme: 'dark' },
      }));
    }
  });
  await page.goto('/');
  await expect(page.getByText('Release sketch', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Main menu' }).click();
  await page.getByRole('link', { name: 'About Sketchify' }).click();
  await expect(page).toHaveURL(landingPath);
  await expect(page.getByRole('button', { name: 'Switch to light theme' })).toBeVisible();
  await page.getByRole('button', { name: 'Switch to light theme' }).click();
  await page.getByRole('link', { name: 'Open whiteboard', exact: true }).first().click();
  await expect(page.getByText('Release sketch', { exact: true })).toBeVisible();
  await expect(page.locator('html')).toHaveClass(/\bdark\b/);
  expect(await page.evaluate(() => {
    const scene = JSON.parse(localStorage.getItem('sketchify.scene.v1')!);
    return scene.elements.map((element: { id: string }) => element.id);
  })).toEqual(['saved-rectangle']);
});
