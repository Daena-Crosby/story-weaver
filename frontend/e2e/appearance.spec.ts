import { expect, test } from '@playwright/test';
import { createProject, manuscript, register, uniqueEmail, watchErrors } from './helpers';

test('welcome page spacing and the manuscript text size control', async ({ page }) => {
  const errors = watchErrors(page);
  const email = uniqueEmail('textsize');
  await register(page, email);
  await page.goto('/welcome');

  // The genre choices must not touch the fields below them.
  const genres = await page.getByRole('group', { name: 'What do you write?' }).boundingBox();
  const kind = await page.getByText('Kind of project').boundingBox();
  expect(kind!.y - (genres!.y + genres!.height)).toBeGreaterThanOrEqual(24);

  const marble = await page.locator('.marble').first().evaluate((el) => getComputedStyle(el, '::before').backgroundImage);
  expect(marble).toContain('marble.svg');

  const projectId = await createProject(page, 'Small print');
  await page.goto(`/projects/${projectId}/write`);
  await page.getByRole('button', { name: 'Start chapter one' }).click();
  await expect(manuscript(page)).toHaveCSS('font-size', '18px');

  await page.getByRole('button', { name: 'Text size' }).click();
  await page.getByRole('button', { name: 'Larger text' }).click();
  await expect(manuscript(page)).toHaveCSS('font-size', '19px');
  await page.getByRole('slider', { name: 'Manuscript text size' }).focus();
  await page.keyboard.press('End');
  await expect(manuscript(page)).toHaveCSS('font-size', '22px');
  await expect(page.getByRole('button', { name: 'Larger text' })).toBeDisabled();
  await expect(page.locator('html')).toHaveCSS('font-size', '16px');

  // Saved to the account, so it survives a reload and shows in settings.
  await page.waitForTimeout(1200);
  await page.reload();
  await expect(manuscript(page)).toHaveCSS('font-size', '22px');
  await page.goto('/account');
  await expect(page.getByTestId('text-size-preview')).toHaveCSS('font-size', '22px');
  expect(errors).toEqual([]);
});
