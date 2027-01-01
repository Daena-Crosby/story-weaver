import { expect, test } from '@playwright/test';
import { uniqueEmail, watchErrors } from './helpers';

test.describe('Google and Microsoft sign-in', () => {
  // The stand-in provider exists only in the local development stack.
  test.skip(process.env.E2E_TARGET === 'supabase', 'Requires real provider accounts.');

  test('signs a new writer in, returns them to where they were going, and lets them delete the account', async ({ page }) => {
    const errors = watchErrors(page);
    const email = uniqueEmail('oauth');

    await page.goto('/account');
    await expect(page).toHaveURL(/\/auth\/sign-in/);
    await page.getByRole('button', { name: 'Continue with Google' }).click();
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Name').fill('Grace Hopper');
    await page.getByRole('button', { name: 'Continue' }).click();

    await page.getByRole('button', { name: 'Skip for now' }).click();
    await expect(page).toHaveURL(/\/library/);

    await page.goto('/account');
    await expect(page.getByLabel('Display name')).toHaveValue('Grace Hopper');
    await expect(page.getByText('You sign in with: Google')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Email me a password link' })).toBeVisible();

    await page.getByRole('button', { name: 'Delete my account' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel('Your password')).toHaveCount(0);
    await dialog.getByLabel('Type DELETE to confirm').fill('DELETE');
    await dialog.getByRole('button', { name: 'Delete everything' }).click();
    await expect(page.getByText('Your account and its contents have been deleted.')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('explains a cancelled sign-in and returns to the usual page next time', async ({ page }) => {
    await page.goto('/auth/sign-up');
    await page.getByRole('button', { name: 'Continue with Microsoft' }).click();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('heading', { name: 'Sign-in not completed' })).toBeVisible();
    await expect(page.getByRole('alert')).toHaveText('Sign-in was cancelled. Nothing was changed.');
    await page.getByRole('link', { name: 'Sign in' }).click();
    await expect(page.getByRole('button', { name: 'Continue with Microsoft' })).toBeVisible();
  });
});
