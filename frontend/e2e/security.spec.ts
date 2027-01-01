import { expect, test } from '@playwright/test';
import { emailedLink, PASSWORD, register, signIn, uniqueEmail } from './helpers';

test('a link sent by someone else cannot sign a reader into another account', async ({ browser }) => {
  // The attacker asks for a reset link to their own account and sends it to a signed-in reader.
  const attackerEmail = uniqueEmail('attacker');
  const attacker = await (await browser.newContext()).newPage();
  await register(attacker, attackerEmail, 'Mallory');
  const victimContext = await browser.newContext();
  const victim = await victimContext.newPage();
  const victimEmail = uniqueEmail('victim');
  await register(victim, victimEmail, 'Vera');

  const other = await (await browser.newContext()).newPage();
  await other.goto('/auth/forgot-password');
  await other.getByLabel('Email').fill(attackerEmail);
  await other.getByRole('button', { name: 'Send reset link' }).click();
  await expect(other.getByRole('status')).toContainText('on its way');

  await victim.goto(await resetLink(attackerEmail));
  await victim.getByRole('button', { name: 'Continue' }).click();
  await expect(victim.getByText(attackerEmail)).toBeVisible();

  await victim.goto('/account');
  await expect(victim.getByLabel('Email')).toHaveValue(victimEmail);
  await victimContext.close();
});

test('confirming an address does not sign in whoever opens the link', async ({ page }) => {
  const email = uniqueEmail('unconfirmed');
  await page.goto('/auth/sign-up');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Confirm your email' })).toBeVisible();
  await page.goto(await emailedLink(email));
  await page.getByRole('button', { name: 'Confirm my email' }).click();
  await expect(page.getByRole('heading', { name: 'Email confirmed' })).toBeVisible();
  await page.goto('/library');
  await expect(page).toHaveURL(/auth\/sign-in/);
  await signIn(page, email);
  await expect(page.getByRole('button', { name: 'Skip for now' })).toBeVisible();
});

/** The newest reset link, which replaces the confirmation link sent earlier. */
async function resetLink(email: string) {
  let link = '';
  await expect.poll(async () => { link = await emailedLink(email); return link; }).toContain('type=recovery');
  return link;
}
