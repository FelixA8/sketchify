import { test, expect } from '@playwright/test';

test('the public homepage and its metadata work without JavaScript', async ({ browser, baseURL, request }) => {
  const page = await browser.newPage({ baseURL, javaScriptEnabled: false });
  try {
    await page.goto('/');
    await expect(page).toHaveTitle('Online Whiteboard for Hand-Drawn Diagrams | Sketchify');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('An online whiteboard for hand-drawn diagrams');
    await expect(page.getByRole('link', { name: 'Open whiteboard' }).first()).toHaveAttribute('href', '/app');
    await expect(page.getByRole('button', { name: 'Try drawing here' })).toBeHidden();

    const footer = page.getByRole('navigation', { name: 'Footer navigation' });
    await expect(footer.getByRole('heading')).toHaveText(['Whiteboard', 'Resources', 'Contact', 'Credits']);
    await expect(footer.getByRole('link', { name: 'Drawing tools' })).toHaveAttribute('href', '#drawing-tools');
    await expect(footer.getByRole('link', { name: 'GitHub repository' })).toHaveAttribute('href', 'https://github.com/FelixA8/sketchify');
    await expect(footer.getByRole('link', { name: 'LinkedIn' })).toHaveAttribute('href', 'https://www.linkedin.com/in/felix-anderson/');
    await expect(footer.getByRole('link', { name: 'GitHub profile' })).toHaveAttribute('href', 'https://github.com/FelixA8');

    const canonical = new URL((await page.locator('link[rel="canonical"]').getAttribute('href'))!);
    expect(canonical.pathname).toBe('/');
    await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
    const sitemap = await request.get('/sitemap.xml');
    const robots = await request.get('/robots.txt');
    const editor = await request.get('/app');
    expect(sitemap.ok()).toBe(true);
    expect(robots.ok()).toBe(true);
    expect(editor.ok()).toBe(true);
    expect(await sitemap.text()).toContain(`<loc>${canonical.href}</loc>`);
    expect(await sitemap.text()).not.toContain('/app</loc>');
    expect(await robots.text()).toContain(`Sitemap: ${new URL('/sitemap.xml', canonical).href}`);
    expect(await editor.text()).toContain('name="robots" content="noindex, follow"');
  } finally { await page.close(); }
});

test('the online whiteboard URL serves the homepage and links to the editor', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  const response = await page.goto('/online-whiteboard');
  expect(response?.ok()).toBe(true);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('An online whiteboard for hand-drawn diagrams');
  await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  const canonical = new URL((await page.locator('link[rel="canonical"]').getAttribute('href'))!);
  expect(canonical.pathname).toBe('/');

  await page.getByRole('link', { name: 'Open whiteboard' }).first().click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.locator('#canvas')).toBeVisible();
});

test('header navigation scrolls to its section and respects reduced motion', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  const nav = page.getByRole('navigation', { name: 'Main navigation' });

  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  await expect(page.locator('html')).toHaveCSS('scroll-behavior', 'smooth');
  await nav.getByRole('link', { name: 'Drawing tools' }).click();
  await expect(page).toHaveURL(/#drawing-tools$/);
  await expect(page.getByRole('heading', { name: 'What are you drawing?' })).toBeInViewport();

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.locator('html')).toHaveCSS('scroll-behavior', 'auto');
  await nav.getByRole('link', { name: 'Contacts' }).click();
  await expect(page).toHaveURL(/#contacts$/);
  await expect(page.getByRole('contentinfo').getByRole('heading', { name: 'Contact', exact: true })).toBeInViewport();
});

for (const [width, colorScheme, gutter] of [
  [320, 'light', 12],
  [390, 'dark', 12],
  [820, 'light', 20],
  [1440, 'light', 32],
  [1440, 'dark', 32],
] as const) {
  test(`landing stays white and fits ${width}px with a ${colorScheme} system preference`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme });
    await page.goto('/');
    const root = page.locator('html');
    await expect(root).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await expect(root).toHaveCSS('background-image', /^radial-gradient\(/);
    await expect(root).toHaveCSS('background-size', '20px 20px');
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#ffffff');
    const handwriting = /^(?:"Patrick Hand"|Patrick Hand),/;
    const patrickHandLoaded = await page.evaluate(async () => {
      await document.fonts.ready;
      return [...document.fonts].some(face => face.family.replace(/["']/g, '') === 'Patrick Hand' && face.status === 'loaded');
    });
    expect(patrickHandLoaded).toBe(true);
    await expect(page.getByRole('link', { name: 'Sketchify' }).first()).toHaveCSS('font-family', handwriting);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCSS('font-family', handwriting);
    await expect(page.getByText('Sketch a flowchart,', { exact: false })).toHaveCSS('font-family', handwriting);
    await expect(page.getByRole('button', { name: 'Try drawing here' })).toHaveCSS('font-family', handwriting);
    await expect(page.getByText('launch-plan.sketchify', { exact: true })).toHaveCSS('font-family', handwriting);
    await expect(page.getByRole('link', { name: 'GitHub repository' })).toHaveCSS('font-family', handwriting);
    await expect(page.getByRole('img', { name: /hand-drawn flowchart/i })).toBeVisible();
    for (const section of [page.getByRole('banner'), page.getByRole('region', { name: 'Take your drawing with you' }), page.getByRole('contentinfo')]) {
      await expect(section).toHaveCSS('margin-inline-start', `${gutter}px`);
      await expect(section).toHaveCSS('margin-inline-end', `${gutter}px`);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await expect(page.locator('iframe')).toHaveCount(0);
    if (testInfo.project.name === 'chromium') {
      await page.screenshot({ path: `artifacts/landing-spacing/${width}-${colorScheme}.png`, fullPage: true });
    }
    for (const name of ['Drawing tools', 'Contacts']) {
      await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name }).click();
      await expect(page).toHaveURL(name === 'Drawing tools' ? /#drawing-tools$/ : /#contacts$/);
    }
  });
}

test('the landing page preserves a previous drawing in the embedded and full editors', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('sketchify.scene.v1', JSON.stringify({
    elements: [{ type: 'rectangle', id: 'old-drawing', x: 180, y: 120, width: 100, height: 80 }],
    local: { name: 'Previous drawing' },
  })));

  const preview = page.getByRole('button', { name: 'Try drawing here' });
  await preview.focus();
  await page.keyboard.press('Enter');
  const frame = page.frameLocator('iframe[title="Sketchify whiteboard editor"]');
  await expect(frame.locator('#welcome')).toBeHidden();
  await frame.getByRole('button', { name: 'Rectangle', exact: true }).click();
  await frame.locator('#canvas').press('Enter');
  const elements = () => page.evaluate(() => JSON.parse(localStorage.getItem('sketchify.scene.v1')!).elements);
  await expect.poll(async () => (await elements()).length).toBe(2);
  await page.getByRole('button', { name: 'Show example' }).click();
  await expect(page.locator('iframe')).toHaveCount(0);
  await expect(page.getByRole('img', { name: /hand-drawn flowchart/i })).toBeVisible();

  await page.getByRole('link', { name: 'Open whiteboard' }).first().click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.locator('#welcome')).toBeHidden();
  await expect(page.locator('#canvas')).toBeVisible();
  expect((await elements())[0].id).toBe('old-drawing');
  expect(await elements()).toHaveLength(2);
  await page.getByRole('button', { name: 'Main menu', exact: true }).click();
  await page.getByRole('link', { name: 'About Sketchify' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('An online whiteboard for hand-drawn diagrams');
  await page.goto('/#object=old-drawing', { waitUntil: 'commit' });
  await expect(page).toHaveURL(/\/app#object=old-drawing$/);
  await expect(page.locator('#selection-info')).toContainText('1 selected');
});

test('the downloadable flowchart opens as an editable Sketchify project', async ({ page }) => {
  await page.goto('/');
  const downloading = page.waitForEvent('download');
  await page.getByRole('link', { name: /Download the example/ }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe('launch-plan.sketchify');
  await page.goto('/app');
  await page.locator('#open-file').setInputFiles((await download.path())!);
  await expect(page.locator('#welcome')).toBeHidden();
  await expect.poll(() => page.evaluate(() => {
    const project = JSON.parse(localStorage.getItem('sketchify.scene.v1') ?? '{}').project;
    return project?.pages[0].elements.some((element: { id: string }) => element.id === 'review');
  })).toBe(true);
});
