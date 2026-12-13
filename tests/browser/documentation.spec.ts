import { expect, test } from '@playwright/test';

test('all documentation topics have standalone pages and appear in the sitemap', async ({ browser, request, baseURL }) => {
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false, viewport: { width: 1440, height: 900 } });
  try {
    const page = await context.newPage();
    await page.goto('/docs');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sketchify documentation');
    const navigation = page.getByRole('navigation', { name: 'Documentation topics' });
    const links = await navigation.getByRole('link').evaluateAll(links => links.map(link => ({
      href: link.getAttribute('href')!, title: link.textContent!.trim(),
    })));
    expect(links).toHaveLength(14);
    expect(new Set(links.map(link => link.href)).size).toBe(14);

    const sitemap = await (await request.get('/sitemap.xml')).text();
    for (const { href, title } of links) {
      const response = await page.goto(href);
      expect(response?.ok()).toBe(true);
      await expect(navigation.getByRole('link', { name: title, exact: true })).toHaveAttribute('aria-current', 'page');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(href === '/docs' ? 'Sketchify documentation' : title);
      expect(sitemap).toContain(href + '</loc>');
    }
    expect((await request.get('/docs/unknown-topic')).status()).toBe(404);
  } finally {
    await context.close();
  }
});

test('desktop guide navigation opens formula examples and jumps to a section', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Docs', exact: true }).click();
  await expect(page).toHaveURL(/\/docs$/);
  await page.getByRole('navigation', { name: 'Documentation topics' }).getByRole('link', { name: 'Writing formulas' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Writing formulas');
  await page.getByRole('main').getByRole('link', { name: 'Formula reference', exact: true }).first().click();
  await expect(page).toHaveURL(/\/docs\/formula-reference$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Formula reference');
  const article = page.getByRole('main');
  const functions = article.getByRole('table').filter({ has: page.getByRole('columnheader', { name: 'Function', exact: true }) });
  await expect(functions.locator('tbody tr')).toHaveCount(40);
  await expect(article.getByText('=SUM(3,5,7)', { exact: true })).toBeVisible();
  await page.getByRole('navigation', { name: 'On this page' }).getByRole('link', { name: 'Conditional totals' }).click();
  await expect(page).toHaveURL(/#conditional-totals$/);
  await expect(article.getByText('=SUMIF(A2:A4,"Open",B2)', { exact: true })).toBeInViewport();
  await expect(article.getByRole('heading', { name: 'Conditional totals' })).toBeInViewport();
  await page.getByRole('navigation', { name: 'Adjacent guides' }).getByRole('link', { name: 'Next → Files and exports' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Files and exports');
});

test('the mobile topic menu opens by keyboard without widening the page', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 820 });
  await page.goto('/docs');
  const disclosure = page.locator('summary').filter({ hasText: 'Browse documentation' });
  await expect(disclosure).toBeVisible();
  const navigation = page.getByRole('navigation', { name: 'Documentation topics' });
  await expect(navigation).toBeHidden();
  await disclosure.focus();
  await page.keyboard.press('Enter');
  await navigation.getByRole('link', { name: 'Formula reference' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Formula reference');
  await expect(navigation).toBeHidden();
  await page.locator('summary').filter({ hasText: 'On this page' }).click();
  await page.getByRole('navigation', { name: 'On this page' }).getByRole('link', { name: 'Math', exact: true }).click();
  await expect(page).toHaveURL(/#math$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test('the whiteboard menu opens docs in a separate tab', async ({ page }) => {
  await page.goto('/app');
  await page.getByRole('button', { name: 'Main menu', exact: true }).click();
  const popupPromise = page.waitForEvent('popup');
  await page.getByRole('link', { name: 'Documentation (opens in a new tab)' }).click();
  const popup = await popupPromise;
  await expect(popup.getByRole('heading', { level: 1 })).toHaveText('Sketchify documentation');
  await expect(page).toHaveURL(/\/app$/);
});

test('the docs theme toggle overrides the system and remembers the choice between visits', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/docs');
  const docs = page.locator('[data-documentation]');
  const light = page.getByRole('button', { name: 'Switch to light mode' });
  const dark = page.getByRole('button', { name: 'Switch to dark mode' });

  await expect(docs).toHaveCSS('background-color', 'rgb(18, 27, 39)');
  await light.press('Enter');
  await expect(dark).toBeFocused();
  await expect(docs).toHaveCSS('background-color', 'rgb(255, 255, 255)');

  await page.getByRole('navigation', { name: 'Documentation topics' }).getByRole('link', { name: 'Writing formulas' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Writing formulas');
  await expect(dark).toBeVisible();
  await page.reload();
  await expect(docs).toHaveCSS('background-color', 'rgb(255, 255, 255)');

  await dark.click();
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(light).toBeVisible();
  await expect(docs).toHaveCSS('background-color', 'rgb(18, 27, 39)');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Docs', exact: true }).click();
  await expect(docs).toHaveCSS('background-color', 'rgb(18, 27, 39)');
});

test('docs scroll normally between firm top and bottom bounds on desktop and phone', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  for (const [width, height] of [[1440, 900], [320, 820]]) {
    await page.setViewportSize({ width, height });
    await page.goto('/docs/formula-reference');
    await expect(page.locator('html')).toHaveCSS('overscroll-behavior-y', 'none');
    await expect(page.locator('html')).toHaveCSS('scroll-behavior', 'auto');
    await expect(page.locator('body')).toHaveCSS('overscroll-behavior-y', 'none');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await expect(page.getByRole('button', { name: /Switch to (light|dark) mode/ })).toBeInViewport();

    const position = () => page.evaluate(() => window.scrollY);
    await page.mouse.move(width / 2, height / 2);
    await page.mouse.wheel(0, -900);
    await expect.poll(position).toBe(0);
    await expect.poll(async () => {
      await page.mouse.wheel(0, 450);
      return position();
    }, { timeout: 15000 }).toBeGreaterThan(0);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const bottom = await position();
    await page.mouse.wheel(0, 900);
    await expect.poll(position).toBe(bottom);
  }
  await page.goto('/');
  await expect(page.locator('html')).toHaveCSS('overscroll-behavior-y', 'auto');
});

test('docs layout fits desktop and phone in both themes', async ({ page }, testInfo) => {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    for (const [device, width, height, path] of [
      ['desktop', 1440, 900, '/docs/drawing-tools'],
      ['mobile', 390, 844, '/docs/formulas'],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      if (device === 'mobile') await page.locator('summary').filter({ hasText: 'Browse documentation' }).click();
      const topics = page.getByRole('navigation', { name: 'Documentation topics' });
      const drawing = (await topics.getByRole('link', { name: 'Drawing tools', exact: true }).boundingBox())!;
      const connectors = topics.getByRole('link', { name: 'Flowcharts and connectors', exact: true });
      const next = (await connectors.boundingBox())!;
      expect(next.y - drawing.y - drawing.height).toBeCloseTo(4);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      if (testInfo.project.name === 'chromium') {
        if (device === 'desktop') await connectors.hover();
        await page.screenshot({ path: testInfo.outputPath(device + '-' + colorScheme + '.png'), animations: 'disabled' });
      }
    }
  }
});
