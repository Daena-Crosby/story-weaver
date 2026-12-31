import { expect, type Page } from '@playwright/test';

export const PASSWORD = 'Quill and ink 1';
export const uniqueEmail = (name: string) => `${name}.${Date.now()}.${Math.floor(Math.random() * 1e4)}@example.test`;

/** Reads the newest emailed link, from the local stack or from Supabase's Mailpit. */
export async function emailedLink(email: string): Promise<string> {
  const base = process.env.E2E_MAIL_URL!;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (process.env.E2E_TARGET === 'supabase') {
      const search = await (await fetch(`${base}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)).json() as { messages?: { ID: string }[] };
      if (search.messages?.length) {
        const message = await (await fetch(`${base}/api/v1/message/${search.messages[0]!.ID}`)).json() as { Text: string };
        const link = /https?:\/\/[^\s()[\]<>]*token_hash=[^\s()[\]<>]+/.exec(message.Text)?.[0];
        if (link) return link.replace(/&amp;/g, '&');
      }
    } else {
      const mail = await (await fetch(`${base}/__dev/mail?to=${encodeURIComponent(email)}`)).json() as { link: string }[];
      if (mail.length) return mail.at(-1)!.link;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`No email arrived for ${email}`);
}

export async function register(page: Page, email: string, name = 'Ada') {
  await page.goto('/auth/sign-up');
  await page.getByLabel('Name (optional)').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Confirm your email' })).toBeVisible();
  await page.goto(await emailedLink(email));
  await page.getByRole('button', { name: 'Confirm my email' }).click();
  // Confirming never signs in by itself; the password proves the account is the reader's.
  await page.getByRole('link', { name: 'Sign in' }).click();
  await expect(page.getByLabel('Email')).toHaveValue(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await expect(page.getByRole('heading', { name: 'The Catalogue' })).toBeVisible();
}

export async function signIn(page: Page, email: string, password = PASSWORD) {
  await page.goto('/auth/sign-in');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

export async function createProject(page: Page, title: string) {
  await page.goto('/library');
  await page.getByRole('button', { name: /^(New project|Begin a project)$/ }).first().click();
  await page.getByLabel('Title').fill(title);
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(page).toHaveURL(/\/projects\/[0-9a-f-]+\/overview/);
  return /projects\/([0-9a-f-]+)/.exec(page.url())![1]!;
}

export const manuscript = (page: Page) => page.getByRole('textbox', { name: 'Manuscript text' });
export const saveStatus = (page: Page) => page.getByTestId('save-status').first();

/** Collects unexpected browser errors so a journey cannot pass while the console is complaining. */
export function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error' && !/Failed to load resource/.test(message.text())) errors.push(message.text()); });
  return errors;
}
