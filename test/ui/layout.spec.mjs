// Every screen, language and colour scheme: accessible (axe), no sideways overflow, no missing texts.
import AxeBuilder from '@axe-core/playwright';
import { test, expect, openExample, clickPlan, floor, press } from './app.mjs';

async function check(page, what) {
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect.soft(wide, `${what}: wider than the screen`).toBeLessThanOrEqual(0);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect.soft(violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => `${what}: ${v.id} ${v.nodes.map((n) => n.target.join(' ')).slice(0, 5).join(' | ')}`)).toEqual([]);
}

for (const [lang, scheme] of [['en', 'light'], ['en', 'dark'], ['sv', 'light'], ['nl', 'light']]) {
  test(`screens in ${lang}, ${scheme}`, async ({ page }) => {
    test.setTimeout(90_000); // axe on fourteen screens
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto(`?lang=${lang}`);
    await expect(page.locator('#dlg')).toBeVisible();
    await check(page, 'welcome');
    await page.keyboard.press('Escape');
    await check(page, 'start');
    const p = (await floor(page)).points.find((x) => x.type === 'switch');
    await clickPlan(page, p);
    await check(page, 'point');
    for (const name of ['checks', 'groups', 'panel', 'bom']) {
      await page.locator(`#tab-${name}`).click();
      await expect(page.locator(`#tab-${name}`)).toHaveAttribute('aria-selected', 'true');
      await check(page, name);
      if (name !== 'groups') continue;
      // the test protocol of the home and of one group
      await page.locator('[data-test="protocol"]').click();
      await check(page, 'protocol');
      await page.locator('[data-act="allGroups"]').click();
      await page.locator('#tabbody .listrow[data-key]').first().click();
      await page.locator('details[data-fold="tests"] > summary').click();
      await check(page, 'measurements');
      await page.locator('[data-act="clearFocus"]').click();
    }
    // the layers, the search and the menu of the right mouse button
    await page.locator('#layersToggle').click();
    await check(page, 'layers');
    await page.locator('#layersToggle').click();
    await page.keyboard.press('Control+k');
    await expect(page.locator('#find')).toBeVisible();
    await check(page, 'search');
    await page.keyboard.press('Escape');
    await clickPlan(page, p, { button: 'right' });
    await expect(page.locator('#pop')).toBeVisible();
    await check(page, 'actions');
    await page.keyboard.press('Escape');
    for (const button of ['btnSettings', 'btnHelp']) {
      if (!await page.locator(`#${button}`).isVisible()) { await page.locator('#menuBtn').click(); await check(page, 'menu'); }
      await page.locator(`#${button}, [data-for=${button}]`).filter({ visible: true }).click();
      await expect(page.locator('#dlg')).toBeVisible();
      await check(page, button);
      await page.keyboard.press('Escape');
    }
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    // names of the example and codes that are the same in every language
    const same = /^(TN-C-S|TN-S|TT|Example: one-storey house|Kök|Entré|Matsal|Rum|Hall|WC|Dusch\/Tvätt|Sub-panel .*|[\d.,\s]+.*)$/;
    const missing = await page.evaluate(async () => (await import('./js/ui/i18n.js')).missing());
    if (lang !== 'en') expect(missing.filter((x) => !same.test(x))).toEqual([]);
  });
}

test('drawing and side panel are both on the screen', async ({ page }) => {
  await openExample(page);
  const size = page.viewportSize();
  for (const name of ['Floor plan', 'Details']) {
    const box = await page.getByRole(name === 'Details' ? 'complementary' : 'application', { name }).boundingBox();
    expect(box.y + box.height, name).toBeLessThanOrEqual(size.height + 1);
    expect(box.height, name).toBeGreaterThan(200);
  }
});

test('page styles do not reach the drawing: its texts keep their size', async ({ page }) => {
  await openExample(page);
  const wrong = await page.evaluate(() => [...document.querySelectorAll('#canvas text[font-size]')]
    .filter((x) => Math.abs(parseFloat(getComputedStyle(x).fontSize) - parseFloat(x.getAttribute('font-size'))) > 1e-3).map((x) => x.outerHTML));
  expect(wrong).toEqual([]);
});

for (const colorScheme of ['light', 'dark']) {
  test(`pages for search engines, ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    for (const p of ['', 'nl/', 'nl/stopcontacten-keuken/', 'sv/el-i-badrum-zoner/', 'en/consumer-unit-and-circuits/', 'nl/zelf-elektra-aanleggen-zweden/', 'sv/elritning-hus/']) {
      await page.goto(`../${p}`);
      await check(page, p || 'home');
    }
    await page.goto('../nl/stopcontacten-keuken/');
    await page.locator('main .button').first().click();
    await expect(page).toHaveURL(/app\/\?lang=nl/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'nl');
  });
}
