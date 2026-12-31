import { expect, test, type Page } from '@playwright/test';
import { createProject, manuscript, register, saveStatus, uniqueEmail } from './helpers';

const WIDTHS = [320, 390, 768, 1366];

/** Problems a reader on a phone would hit on the page as it stands. */
function problems() {
  const visible = (el: Element) => {
    const box = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return box.width > 1 && box.height > 1 && style.visibility !== 'hidden' && !el.closest('.sr-only, [aria-hidden="true"], [inert]');
  };
  const name = (el: Element) => (el.getAttribute('aria-label') || (el as HTMLElement).innerText || el.getAttribute('type') || el.tagName).trim().slice(0, 30);
  const found: string[] = [];
  const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
  if (overflow > 0) {
    const clipped = (el: Element) => { for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) if (getComputedStyle(a).overflowX !== 'visible') return true; return false; };
    const widest = [...document.querySelectorAll('body *')].filter((el) => el.getBoundingClientRect().right > document.documentElement.clientWidth + 1 && !clipped(el));
    found.push(`scrolls sideways by ${overflow}px: ${widest.slice(0, 3).map((el) => `${el.tagName.toLowerCase()}.${String(el.getAttribute('class')).slice(0, 60)} "${name(el)}"`).join(' | ')}`);
  }
  if (window.innerWidth >= 768) return found;

  for (const el of document.querySelectorAll('input:not([type=checkbox], [type=radio], [type=file], [type=range]), select, textarea')) {
    if (visible(el) && parseFloat(getComputedStyle(el).fontSize) < 16) found.push(`small field text: ${name(el)}`);
  }
  for (const el of document.querySelectorAll('button, a.btn, select, input:not([type=checkbox], [type=radio], [type=file]), [role=menuitem]')) {
    if (!visible(el)) continue;
    const box = el.getBoundingClientRect();
    if (box.height < 43.5 || box.width < 43.5) found.push(`small target: ${name(el)} ${Math.round(box.width)}x${Math.round(box.height)}`);
  }
  return found;
}

async function check(page: Page, label: string, report: string[]) {
  await page.waitForLoadState('networkidle');
  await expect(page.locator('.skeleton')).toHaveCount(0);
  for (const problem of await page.evaluate(problems)) report.push(`${label} @${page.viewportSize()!.width}: ${problem}`);
}

test('every page fits phones, tablets and desktops', async ({ page, browser }) => {
  test.setTimeout(240_000);
  const report: string[] = [];
  const email = uniqueEmail('layout');
  await register(page, email, 'Bartholomew Featherstonehaugh');
  const projectId = await createProject(page, 'The Extraordinarily Long Chronicle of the Lighthouse Keepers');

  await page.goto(`/projects/${projectId}/write`);
  await page.getByRole('button', { name: 'Start chapter one' }).click();
  await page.getByRole('textbox', { name: 'Chapter title' }).fill('A chapter with a rather long title about the causeway');
  await manuscript(page).click();
  await page.keyboard.type('The lamp burned low while the tide came in over the causeway.');
  await expect(saveStatus(page)).toContainText('Saved', { timeout: 20_000 });
  await page.goto(`/projects/${projectId}/characters`);
  await page.getByRole('button', { name: 'New character' }).click();
  await expect(page.getByLabel('Character name')).toHaveValue('Unnamed character');
  const characterUrl = page.url();
  await page.goto(`/projects/${projectId}/plot`);
  await page.getByRole('button', { name: 'New scene' }).click();
  await expect(page.getByLabel('Scene title')).toBeVisible();
  await page.goto(`/projects/${projectId}/world`);
  await page.getByRole('button', { name: 'New entry' }).click();
  await expect(page.getByLabel('Entry title')).toHaveValue('Untitled entry');
  const entryUrl = page.url();
  await page.goto(`/projects/${projectId}/maps`);
  await page.getByRole('button', { name: 'Unroll a blank map' }).click();
  await page.getByLabel('Map name').fill('The Reach');
  await page.getByRole('button', { name: 'Create map' }).click();
  await expect(page.getByTestId('map-canvas')).toBeVisible();
  const mapUrl = page.url();

  const signedIn = ['/welcome', '/library', '/account', ...['overview', 'write', 'plot', 'settings'].map((p) => `/projects/${projectId}/${p}`), characterUrl, entryUrl, mapUrl];
  const guest = await (await browser.newContext()).newPage();

  for (const width of WIDTHS) {
    const size = { width, height: width < 700 ? 800 : 900 };
    await page.setViewportSize(size);
    await guest.setViewportSize(size);
    for (const path of ['/', '/auth/sign-in', '/auth/sign-up', '/auth/forgot-password', '/privacy']) {
      await guest.goto(path);
      await check(guest, path, report);
    }
    for (const path of signedIn) {
      await page.goto(path);
      await check(page, path.replace(/^https?:\/\/[^/]+/, '').replace(projectId, ':id'), report);
    }
    await page.goto('/library');
    await page.getByRole('button', { name: /^(New project|Begin a project)$/ }).first().click();
    await check(page, 'new project dialog', report);
    await page.goto(`/projects/${projectId}/settings`);
    await page.getByRole('button', { name: 'Export manuscript' }).click();
    await check(page, 'export dialog', report);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Export story bible' }).click();
    await check(page, 'story bible dialog', report);
  }
  await guest.context().close();
  expect([...new Set(report)]).toEqual([]);
});
