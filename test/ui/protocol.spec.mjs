// What the installer fills in: address and installer, on the protocol and the drawings.
import { test, expect, openExample, project } from './app.mjs';

export async function openReport(page) {
  const [report] = await Promise.all([page.waitForEvent('popup'), page.getByRole('button', { name: 'Report / print' }).click()]);
  await expect(report.getByRole('button', { name: 'Print / save as PDF' })).toBeVisible();
  return report;
}
/** For a look at the result: tools/out/ is not kept in git. */
const shot = (target, name, info) => target.screenshot({ path: `tools/out/${name}-${info.project.name}.png` });

test('address and installer: from the settings to the protocol and the title block, not into a link', async ({ page, context }, info) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openExample(page);
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('Address', { exact: true }).fill('Storgatan 1, 123 45 Lund');
  await page.getByLabel(/Property designation/).fill('Lunden 4:12');
  await page.getByLabel('Installer: company').fill('El & Son AB');
  await page.getByLabel('Installer: person').fill('Kim Berg');
  await page.getByLabel(/Registration/).fill('SE-77');
  await expect(page.getByRole('dialog')).toContainText('a copied link leaves them out');
  await shot(page, 'settings', info);
  await page.getByRole('button', { name: 'Save' }).last().click();
  const report = await openReport(page);
  await expect(report.locator('.protocol')).toContainText('El & Son AB · Kim Berg · SE-77');
  await expect(report.locator('.sheet svg').first()).toContainText('Address: Storgatan 1, 123 45 Lund · Lunden 4:12');
  await shot(report.locator('.sheet svg').first(), 'sheet', info);
  await page.getByRole('button', { name: 'Copy link' }).click();
  await expect(page.getByRole('status')).toContainText('without the background image, the address and the names');
  const other = await context.newPage();
  await other.goto(await page.evaluate(() => navigator.clipboard.readText()));
  await other.waitForFunction(() => window.__app?.store.project);
  expect((await project(other)).details).toBeUndefined();
  // the field is empty again after it was cleared
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('Address', { exact: true }).fill('');
  await page.getByRole('button', { name: 'Save' }).last().click();
  expect((await project(page)).details.address).toBeUndefined();
});
