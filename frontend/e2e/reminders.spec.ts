import { expect, test } from '@playwright/test';
import { createProject, manuscript, register, saveStatus, uniqueEmail, watchErrors } from './helpers';

test('daily word goal reminders: opting in, progress and the in-app reminder', async ({ page }) => {
  const errors = watchErrors(page);
  await register(page, uniqueEmail('goal'));

  await page.goto('/account');
  const reminders = page.getByRole('region', { name: 'Reminders' });
  const toggle = reminders.getByRole('checkbox', { name: /Remind me/ });
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  // Headless browsers refuse the permission prompt, so the app falls back to its own reminder.
  await reminders.getByLabel('Remind me at').fill('00:00');
  await page.waitForTimeout(800);
  await page.reload();
  await expect(toggle).toBeChecked();
  await expect(reminders.getByLabel('Remind me at')).toHaveValue('00:00');

  const projectId = await createProject(page, 'Goal setting');
  await expect(page.getByRole('complementary', { name: 'Writing reminder' })).toContainText('1,000 words remain');
  await page.getByRole('link', { name: 'Write now' }).click();
  await page.getByRole('button', { name: 'Start chapter one' }).click();
  await manuscript(page).click();
  await page.keyboard.type('Seven words are written on this line.');
  await expect(saveStatus(page)).toContainText('Saved', { timeout: 20_000 });

  await page.goto(`/projects/${projectId}/overview`);
  await expect(page.getByTestId('today-words')).toHaveText('7 of 1,000 words');
  await expect(page.getByRole('complementary', { name: 'Writing reminder' })).toContainText('993 words remain');
  await page.getByRole('button', { name: 'Not today' }).click();
  await page.reload();
  await expect(page.getByTestId('today-words')).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Writing reminder' })).toHaveCount(0);
  expect(errors).toEqual([]);
});
