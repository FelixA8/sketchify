import { expect, test, type BrowserContext } from '@playwright/test';

const landingPath = '/online-whiteboard';
const editorUrl = 'https://trysketchify.vercel.app/';

async function useBuiltEditor(context: BrowserContext, baseURL: string) {
  await context.route(`${editorUrl}**`, async route => {
    const { pathname, search } = new URL(route.request().url());
    const response = await route.fetch({ url: new URL(pathname + search, baseURL).href });
    await route.fulfill({ response });
  });
}

test('exports the landing and embed while keeping the editor out of search', async ({ request }) => {
  const landing = await request.get(landingPath);
  expect(landing.ok()).toBe(true);
  const html = await landing.text();
  expect(html).toContain('<title>Online Whiteboard for Hand-Drawn Diagrams | Sketchify</title>');
  expect(html).toContain('<meta name="robots" content="index, follow"');
  expect(html).toContain('An online whiteboard for');
  expect(html).toContain('Your drawings stay in your browser');
  expect(html).toMatch(/<iframe[^>]+src="https:\/\/trysketchify\.vercel\.app\/"/);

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

for (const [device, viewport] of [
  ['desktop', { width: 1440, height: 1000 }],
  ['mobile', { width: 390, height: 844 }],
] as const) {
  test(`landing embeds the full editor on ${device} and opens it in a separate tab`, async ({ page, context, baseURL, browserName }) => {
    await useBuiltEditor(context, baseURL!);
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewportSize(viewport);
    await page.goto(landingPath);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('An online whiteboard for hand-drawn diagrams');

    const iframe = page.locator('iframe[title="Sketchify whiteboard editor"]');
    await expect(iframe).toHaveAttribute('src', editorUrl);
    await iframe.scrollIntoViewIfNeeded();
    const editor = iframe.contentFrame();
    await expect(editor.locator('#canvas')).toBeVisible();
    await expect(editor.getByRole('navigation', { name: 'Drawing tools' })).toBeVisible();

    for (const theme of ['light', 'dark']) {
      if (theme === 'dark') {
        const themeButton = page.getByRole('button', { name: 'Switch to dark theme' });
        await themeButton.focus();
        await page.keyboard.press('Enter');
        await expect(page.getByRole('button', { name: 'Switch to light theme' })).toBeFocused();
        await editor.getByRole('button', { name: 'Main menu' }).click();
        await editor.getByRole('button', { name: 'Dark', exact: true }).click();
        await expect(editor.locator('html')).toHaveClass(/\bdark\b/);
        await editor.locator('body').press('Escape');
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
      await page.screenshot({ path: `artifacts/landing/${device}-${theme}-${browserName}.png`, fullPage: true });
    }

    const standalone = page.getByRole('link', { name: 'Open the editor in a new tab' });
    await expect(standalone).toHaveAttribute('href', editorUrl);
    const [tab] = await Promise.all([page.waitForEvent('popup'), standalone.click()]);
    await expect(tab).toHaveURL(editorUrl);
    await expect(tab.locator('#canvas')).toBeVisible();
    await tab.close();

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

test('draws inside the embedded editor and opens About Sketchify at the top level', async ({ page, context, baseURL }) => {
  await useBuiltEditor(context, baseURL!);
  await page.goto(landingPath);
  const iframe = page.locator('iframe[title="Sketchify whiteboard editor"]');
  const editor = iframe.contentFrame();
  const canvas = editor.locator('#canvas');
  await editor.getByRole('button', { name: 'Rectangle', exact: true }).click();
  await canvas.scrollIntoViewIfNeeded();
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + 100, box.y + 100);
  await page.mouse.down();
  await page.mouse.move(box.x + 240, box.y + 180, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => canvas.evaluate(() => {
    const scene = JSON.parse(localStorage.getItem('sketchify.scene.v1') || '{}');
    return scene.elements?.map((element: { type: string }) => element.type) ?? [];
  })).toContain('rectangle');

  await editor.getByRole('button', { name: 'Main menu' }).click();
  await editor.getByRole('link', { name: 'About Sketchify' }).click();
  await expect(page).toHaveURL(new URL(landingPath, editorUrl).href);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});

test('the editor menu opens the landing and the return link restores the saved drawing', async ({ page, context, baseURL }) => {
  await useBuiltEditor(context, baseURL!);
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
