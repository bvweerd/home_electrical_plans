// What the installer fills in: address and installer, and the measured values.
import { test, expect, openExample, project, tab, panel } from './app.mjs';

async function openReport(page) {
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
  await expect(report.locator('.sheet svg').first()).toContainText(/Storgatan 1, 123 45 Lund\s*Property\s*Lunden 4:12/);
  await shot(report.locator('.sheet svg').first(), 'sheet', info);
  await page.getByRole('button', { name: 'Copy link' }).click();
  await expect(page.getByRole('status')).toContainText('without the background image, the address and the names');
  const other = await context.newPage();
  await other.goto(await page.evaluate(() => navigator.clipboard.readText()));
  // the own plan is shown first; the message comes once the one from the link is loaded
  await expect(other.getByRole('status')).toContainText('Plan loaded from the link');
  expect((await project(other)).details).toBeUndefined();
  // the field is empty again after it was cleared
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('Address', { exact: true }).fill('');
  await page.getByRole('button', { name: 'Save' }).last().click();
  expect((await project(page)).details.address).toBeUndefined();
});

test('measured values: entered per group, RCD and home, checked, printed, and to be measured again after a change', async ({ page }, info) => {
  await openExample(page);
  const wide = () => page.evaluate(() => Math.max(document.documentElement.scrollWidth - innerWidth, document.querySelector('#tabbody').scrollWidth - document.querySelector('#tabbody').clientWidth));
  await tab(page, 'Groups');
  // the home: who, when, with what, the meter and the visual inspection
  await panel(page).getByRole('button', { name: /Inspection and test protocol/ }).click();
  await page.getByLabel('Measured by').fill('Kim Berg');
  await page.getByLabel('Date', { exact: true }).fill('2026-12-20');
  await page.getByLabel(/^Instrument/).fill('Tester 5, no. 123');
  await page.getByLabel(/Loop impedance at the meter/).fill('0.3');
  await page.getByLabel(/Bathroom zones/).selectOption('ok');
  await expect(panel(page)).toContainText('2 of ');
  await shot(page, 'protocol', info);
  expect(await wide()).toBeLessThanOrEqual(0);
  // a group
  await panel(page).getByRole('button', { name: /All groups/ }).click();
  const group = panel(page).getByRole('button', { name: /Lighting and outlets/ }).first();
  await group.click();
  await panel(page).getByText('Measurements', { exact: false }).first().click();
  const zs = page.getByLabel('Loop impedance, Zs (Ω)');
  await zs.fill('0');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('status')).toContainText('not possible');
  await expect(zs).toHaveValue('');
  await zs.fill('0.9');
  await page.keyboard.press('Tab');
  await expect(panel(page)).toContainText('checked: at most 1.53');
  await page.getByLabel(/^Insulation resistance/).fill('0.4');
  await page.getByLabel('Polarity').selectOption('ok');
  await expect(panel(page)).toContainText('outside the limit: at least 1');
  await expect(panel(page)).toContainText('not measured');
  await page.getByLabel(/^Insulation resistance/).scrollIntoViewIfNeeded();
  await shot(page, 'group', info);
  expect(await wide()).toBeLessThanOrEqual(0);
  // an RCD
  await panel(page).getByRole('button', { name: /All groups/ }).click();
  await panel(page).getByText(/Tests of the RCDs/).click();
  await panel(page).getByRole('button', { name: /JFB1/ }).last().click();
  await page.getByLabel('Trip time at IΔn (ms)').fill('28');
  await page.keyboard.press('Tab');
  await expect(panel(page)).toContainText('checked: at most 300');
  expect(await wide()).toBeLessThanOrEqual(0);
  await tab(page, /Checks/);
  await expect(panel(page)).toContainText('the measured insulation resistance of 0.4 MΩ is below 1 MΩ');
  // saved, and printed
  await page.reload();
  await expect(page.getByLabel('Project name')).toHaveValue(/Example/);
  let report = await openReport(page);
  await expect(report.locator('.protocol')).toContainText('Kim Berg');
  await expect(report.locator('.protocol')).toContainText('0.9 ✓');
  await expect(report.locator('.protocol')).toContainText('0.4 ✗');
  await shot(report.locator('.protocol'), 'paper', info);
  await report.close();
  // the group gets another breaker: the old values are no results any more
  await tab(page, 'Groups');
  await panel(page).getByRole('button', { name: /Lighting and outlets.*outside the limit/ }).click();
  await page.getByLabel('Protection (A)').selectOption('6');
  await expect(panel(page).locator('details[data-fold="tests"] > summary')).toContainText('measure again');
  await panel(page).locator('details[data-fold="tests"] > summary').click();
  await expect(page.getByLabel('Loop impedance, Zs (Ω)')).toHaveValue('');
  await expect(panel(page)).toContainText('before the change: 0.9');
  await shot(page, 'again', info);
  report = await openReport(page);
  await expect(report.locator('.protocol')).toContainText('measure again (before the change: 0.9)');
});
