// Automated WCAG checks. These catch a useful subset only; keyboard and screen reader testing is still required.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { createProject, register, uniqueEmail } from './helpers';

async function scan(page: Page, label: string) {
  // Entrance animations fade text in; contrast is only meaningful once they finish.
  await page.waitForTimeout(700);
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect.soft(result.violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`), label).toEqual([]);
}

test('public pages have no detectable accessibility violations', async ({ page }) => {
  for (const path of ['/', '/auth/sign-in', '/auth/sign-up', '/auth/forgot-password', '/privacy']) {
    await page.goto(path);
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    await scan(page, path);
  }
});

test('signed-in pages have no detectable accessibility violations in either theme', async ({ page }) => {
  test.setTimeout(240_000);
  await register(page, uniqueEmail('access'));
  const id = await createProject(page, 'Accessible Volume');
  const base = `/projects/${id}`;

  await page.goto(`${base}/write`);
  await page.getByRole('button', { name: 'Start chapter one' }).click();
  await page.getByRole('textbox', { name: 'Manuscript text' }).click();
  await page.keyboard.type('Words.');
  await page.goto(`${base}/characters`);
  await page.getByRole('button', { name: 'Open the first dossier' }).click();
  await page.getByLabel('Character name').waitFor();
  await page.goto(`${base}/plot`);
  await page.getByRole('button', { name: 'Write the first card' }).click();
  await page.getByRole('complementary', { name: 'Scene inspector' }).waitFor();
  await page.goto(`${base}/world`);
  await page.getByRole('button', { name: 'File an entry' }).click();
  await page.getByLabel('Entry title').waitFor();
  await page.goto(`${base}/maps`);
  await page.getByRole('button', { name: 'Unroll a blank map' }).click();
  await page.getByRole('button', { name: 'Create map' }).click();
  await page.getByTestId('map-canvas').waitFor();

  const pages: [string, () => Promise<unknown>][] = [
    ['/library', () => page.getByRole('article').first().waitFor()],
    [`${base}/overview`, () => page.getByRole('heading', { name: 'Accessible Volume', level: 1 }).waitFor()],
    [`${base}/write`, () => page.getByRole('textbox', { name: 'Manuscript text' }).waitFor()],
    [`${base}/characters`, () => page.getByLabel('Character name').waitFor()],
    [`${base}/plot`, () => page.getByRole('tab', { name: 'Scene board' }).waitFor()],
    [`${base}/world`, () => page.getByRole('navigation', { name: 'Archive categories' }).waitFor()],
    [`${base}/maps`, () => page.getByTestId('map-canvas').waitFor()],
    [`${base}/settings`, () => page.getByRole('heading', { name: 'Project settings' }).waitFor()],
    ['/account', () => page.getByRole('heading', { name: 'Account settings' }).waitFor()],
  ];
  for (const theme of ['Dark walnut', 'Parchment']) {
    await page.goto('/account');
    await page.getByRole('radio', { name: theme }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme === 'Parchment' ? 'parchment' : 'walnut');
    for (const [path, ready] of pages) {
      await page.goto(path);
      await ready();
      await scan(page, `${theme} ${path}`);
    }
  }
});
