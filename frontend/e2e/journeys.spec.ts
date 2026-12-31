import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { createProject, emailedLink, manuscript, PASSWORD, register, saveStatus, signIn, uniqueEmail, watchErrors } from './helpers';

test.describe.serial('a writer\'s journey', () => {
  const email = uniqueEmail('writer');
  let page: Page;
  let projectId: string;
  let errors: string[];

  test.beforeAll(async ({ browser }) => {
    page = await (await browser.newContext()).newPage();
    errors = watchErrors(page);
  });
  test.afterAll(async () => { await page.context().close(); });
  test.afterEach(() => { expect(errors).toEqual([]); });

  test('1. registers, verifies the email, signs out and signs in', async () => {
    await register(page, email);
    await page.getByRole('button', { name: 'Account menu' }).click();
    await page.getByRole('menuitem', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/auth\/sign-in/);
    await page.goto('/library');
    await expect(page).toHaveURL(/auth\/sign-in/);
    await signIn(page, email);
    await expect(page.getByRole('heading', { name: 'The Catalogue' })).toBeVisible();
  });

  test('2. creates a project', async () => {
    projectId = await createProject(page, 'The Salt Road');
    await expect(page.getByRole('heading', { name: 'The Salt Road', level: 1 })).toBeVisible();
  });

  test('3 and 4. writes a chapter and finds it intact after a reload', async () => {
    await page.goto(`/projects/${projectId}/write`);
    await page.getByRole('button', { name: 'Start chapter one' }).click();
    await manuscript(page).click();
    await page.keyboard.type('The tide had taken the lower step again.');
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'Bold' }).click();
    await page.keyboard.type('Mallory lit the lamp.');
    await expect(page.getByTestId('word-count')).toContainText('12 words');
    await expect(saveStatus(page)).toContainText('Saved');
    await page.reload();
    await expect(manuscript(page)).toContainText('The tide had taken the lower step again.');
    await expect(manuscript(page).locator('strong')).toHaveText('Mallory lit the lamp.');
    await expect(page.getByTestId('word-count')).toContainText('12 words');
  });

  test('keeps edits made offline and sends them on reconnection', async () => {
    await page.context().setOffline(true);
    await manuscript(page).click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type(' Written on a train.');
    await expect(saveStatus(page)).toContainText('Offline');
    await page.context().setOffline(false);
    await expect(saveStatus(page)).toContainText('Saved');
    await page.reload();
    await expect(manuscript(page)).toContainText('Written on a train.');
  });

  test('detects a conflicting edit from a second window without losing either text', async () => {
    const other = await page.context().newPage();
    await other.goto(page.url());
    await expect(manuscript(other)).toContainText('Written on a train.');
    await manuscript(other).click();
    await other.keyboard.press('Control+End');
    await other.keyboard.type(' From the other window.');
    await expect(saveStatus(other)).toContainText('Saved');
    await other.close();

    await manuscript(page).click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type(' From this window.');
    const dialog = page.getByRole('dialog', { name: 'This chapter changed elsewhere' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('From the other window.');
    await expect(dialog).toContainText('From this window.');
    await dialog.getByRole('button', { name: 'Keep my text' }).click();
    await expect(saveStatus(page)).toContainText('Saved');
    await page.reload();
    await expect(manuscript(page)).toContainText('From this window.');
    await page.getByRole('button', { name: 'Notes' }).click();
    await expect(page.getByRole('button', { name: /Other copy, kept during a conflict/ })).toBeVisible();
    await page.getByRole('button', { name: 'Notes' }).click();
  });

  test('6. creates and edits characters and relates them', async () => {
    await page.goto(`/projects/${projectId}/characters`);
    await page.getByRole('button', { name: 'New character' }).click();
    await expect(page.getByLabel('Character name')).toHaveValue('Unnamed character');
    await page.getByLabel('Character name').fill('Mallory Quist');
    await page.getByLabel('One-line hook').fill('Keeps the tide ledger.');
    await page.getByLabel('Add tag').fill('keeper');
    await page.getByLabel('Add tag').press('Enter');
    await page.getByLabel('Add tag').fill('liar');
    await page.getByLabel('Add tag').press('Enter');
    await expect(saveStatus(page)).toContainText('Saved');
    await page.getByRole('button', { name: 'New character' }).click();
    await expect(page.getByLabel('Character name')).toHaveValue('Unnamed character');
    await page.getByLabel('Character name').fill('Bram Ott');
    await expect(saveStatus(page)).toContainText('Saved');
    await page.getByRole('tab', { name: 'Relationships' }).click();
    await page.getByRole('combobox', { name: 'With', exact: true }).selectOption({ label: 'Mallory Quist' });
    await page.getByRole('combobox', { name: 'Relationship', exact: true }).fill('suspects');
    await page.getByRole('button', { name: 'Add relationship' }).click();
    await page.reload();
    await expect(page.getByLabel('Character name')).toHaveValue('Bram Ott');
    await page.getByRole('button', { name: 'Relationship map' }).click();
    await expect(page.getByRole('group', { name: /Relationship map of 2/ })).toContainText('suspects');
    await page.getByRole('button', { name: /Mallory Quist/ }).first().click();
    await expect(page.getByLabel('One-line hook')).toHaveValue('Keeps the tide ledger.');
    await expect(page.getByRole('button', { name: 'Remove tag liar' })).toBeVisible();
  });

  test('8. creates and edits a world entry', async () => {
    await page.goto(`/projects/${projectId}/world`);
    await page.getByRole('button', { name: 'New entry' }).click();
    await expect(page.getByLabel('Entry title')).toHaveValue('Untitled entry');
    await page.getByLabel('Entry title').fill('Saltmarsh Quay');
    await page.getByLabel('Summary').fill('A port that floods twice a day.');
    await page.getByRole('combobox', { name: 'Category' }).selectOption({ label: 'Geography' });
    await page.getByRole('button', { name: 'Add attribute' }).click();
    await page.getByLabel('Attribute 1 name').fill('Population');
    await page.getByLabel('Attribute 1 value').fill('400');
    await expect(saveStatus(page)).toContainText('Saved');
    await page.reload();
    await expect(page.getByLabel('Entry title')).toHaveValue('Saltmarsh Quay');
    await expect(page.getByLabel('Attribute 1 value')).toHaveValue('400');
  });

  test('7. creates a scene and links a character, chapter and location', async () => {
    await page.goto(`/projects/${projectId}/plot`);
    await page.getByRole('button', { name: 'New scene' }).click();
    const inspector = page.getByRole('complementary', { name: 'Scene inspector' });
    await inspector.getByLabel('Scene title').fill('The missing page');
    await inspector.getByRole('combobox', { name: 'Chapter' }).selectOption({ index: 1 });
    await inspector.getByRole('combobox', { name: 'Location' }).selectOption({ label: 'Saltmarsh Quay' });
    await inspector.getByRole('button', { name: 'Mallory Quist' }).click();
    await expect(inspector.getByRole('button', { name: 'Mallory Quist' })).toHaveAttribute('aria-pressed', 'true');
    await expect(inspector.getByTestId('save-status')).toContainText('Saved');
    await page.reload();
    await expect(inspector.getByRole('button', { name: 'Mallory Quist' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('region', { name: 'Chapter 1' })).toContainText('The missing page');
    await page.getByRole('tab', { name: 'Timeline' }).click();
    await expect(page.getByRole('list', { name: 'Chronology' })).toContainText('The missing page');
    await page.getByRole('tab', { name: 'Scene board' }).click();
    await page.goto(`/projects/${projectId}/world`);
    await page.getByRole('button', { name: /Saltmarsh Quay/ }).click();
    await expect(page.getByRole('link', { name: 'The missing page' })).toBeVisible();
  });

  test('9. draws, saves and reloads an editable map', async () => {
    await page.goto(`/projects/${projectId}/maps`);
    await page.getByRole('button', { name: 'Unroll a blank map' }).click();
    await page.getByLabel('Map name').fill('The Reach');
    await page.getByRole('button', { name: 'Create map' }).click();
    const canvas = page.getByTestId('map-canvas');
    await expect(canvas.locator('canvas').first()).toBeVisible();
    const box = (await canvas.boundingBox())!;
    const at = (x: number, y: number) => page.mouse.click(box.x + box.width * x, box.y + box.height * y);

    await page.getByRole('button', { name: 'Landmark', exact: true }).click();
    await at(0.4, 0.4);
    const properties = page.getByRole('region', { name: 'Properties' });
    await properties.getByLabel('Name').fill('The Drowned Bell');
    await properties.getByRole('combobox', { name: 'World archive entry' }).selectOption({ label: 'Saltmarsh Quay' });
    await expect(properties.getByRole('link', { name: 'Open in the archive' })).toBeVisible();

    await page.getByRole('button', { name: 'Region', exact: true }).click();
    await at(0.3, 0.3); await at(0.6, 0.3); await at(0.55, 0.65);
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'Route or river' }).click();
    await at(0.2, 0.7); await at(0.7, 0.55);
    await page.keyboard.press('Enter');

    const elements = page.getByRole('region', { name: 'Elements' });
    await expect(elements.getByRole('listitem')).toHaveCount(3);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(elements.getByRole('listitem')).toHaveCount(2);
    await page.getByRole('button', { name: 'Redo' }).click();
    await expect(saveStatus(page)).toContainText('Saved');
    await page.reload();
    await expect(elements.getByRole('listitem')).toHaveCount(3);

    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export map' }).click();
    await page.getByRole('menuitem', { name: 'SVG vector' }).click();
    const svg = await readFile(await (await download).path(), 'utf8');
    expect(svg).toContain('Saltmarsh Quay');
    expect(svg).toContain('<polygon');
    const png = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export map' }).click();
    await page.getByRole('menuitem', { name: 'PNG image' }).click();
    const bytes = await readFile(await (await png).path());
    expect(bytes.subarray(1, 4).toString()).toBe('PNG');
    expect(bytes.length).toBeGreaterThan(5000);
  });

  test('10. a failed AI request leaves the map and manuscript unchanged', async () => {
    await page.route('**/functions/v1/ai-generate', (route) => route.fulfill({
      status: 502, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ error: { code: 'provider_error', message: 'The AI provider could not be reached. Nothing was changed.' } }),
    }));
    const elements = page.getByRole('region', { name: 'Elements' });
    await page.getByRole('button', { name: 'Draft with AI' }).click();
    const dialog = page.getByRole('dialog', { name: 'Draft a map' });
    await dialog.getByLabel('Your request').fill('A marsh coast');
    await expect(dialog.getByRole('button', { name: 'Generate' })).toBeDisabled();
    await dialog.getByRole('checkbox', { name: /I agree/ }).check();
    await dialog.getByRole('button', { name: 'Generate' }).click();
    await expect(dialog.getByRole('alert')).toContainText('Nothing was changed');
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(elements.getByRole('listitem')).toHaveCount(3);
    await page.unroute('**/functions/v1/ai-generate');
    errors.length = 0;
  });

  test('adds an AI map plan only when accepted', async () => {
    test.skip(process.env.E2E_TARGET === 'supabase', 'Needs the fixture provider or a configured model');
    const elements = page.getByRole('region', { name: 'Elements' });
    await page.getByRole('button', { name: 'Draft with AI' }).click();
    const dialog = page.getByRole('dialog', { name: 'Draft a map' });
    await dialog.getByLabel('Your request').fill('A marsh coast');
    await dialog.getByRole('checkbox', { name: /I agree/ }).check();
    await dialog.getByRole('button', { name: 'Generate' }).click();
    await expect(dialog.getByTestId('ai-provenance')).toContainText('Development fixture');
    // The page behind a modal is hidden from assistive technology, so ask for it explicitly.
    await expect(page.getByRole('region', { name: 'Elements', includeHidden: true }).getByRole('listitem', { includeHidden: true })).toHaveCount(3);
    await dialog.getByRole('button', { name: 'Add to the map as new layers' }).click();
    await expect(elements.getByRole('listitem').nth(5)).toBeVisible();
    await expect(page.getByRole('region', { name: 'Layers' }).locator('input[value="AI · Places"]')).toBeVisible();
    await expect(saveStatus(page)).toContainText('Saved');
  });

  test('uploads a portrait through server-side verification', async () => {
    await page.goto(`/projects/${projectId}/characters`);
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mN89+rJfwAJrQPcDBEkbAAAAABJRU5ErkJggg==', 'base64');
    await page.getByLabel('Choose portrait').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: png });
    await expect(page.getByRole('img', { name: 'Portrait' })).toBeVisible();
    await page.getByLabel('Choose portrait').setInputFiles({ name: 'fake.png', mimeType: 'image/png', buffer: Buffer.from('<html><script>alert(1)</script></html>') });
    await expect(page.getByText('Only PNG, JPEG and WebP images are accepted.')).toBeVisible();
    errors.length = 0;
  });

  test('searches across the project', async () => {
    await page.goto(`/projects/${projectId}/overview`);
    await expect(page.getByRole('heading', { name: 'The Salt Road', level: 1 })).toBeVisible();
    await page.keyboard.press('Control+k');
    await page.getByRole('combobox', { name: 'Search' }).fill('lamp');
    await expect(page.getByRole('option').first()).toContainText('Chapter');
    await page.keyboard.press('Enter');
    await expect(manuscript(page)).toBeVisible();
  });

  test('11. exports the manuscript', async () => {
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Export manuscript' });
    await expect(dialog.getByTestId('export-preview')).toContainText('Mallory lit the lamp.');
    for (const [label, extension] of [['Markdown', 'md'], ['Word (.docx)', 'docx'], ['PDF', 'pdf']] as const) {
      if (!(await dialog.isVisible())) await page.getByRole('button', { name: 'Export', exact: true }).click();
      await dialog.getByRole('radio', { name: label }).check();
      const download = page.waitForEvent('download');
      await dialog.getByRole('button', { name: 'Download' }).click();
      const file = await download;
      expect(file.suggestedFilename()).toBe(`the-salt-road.${extension}`);
      expect((await readFile(await file.path())).length).toBeGreaterThan(50);
      await expect(dialog).toBeHidden();
    }
    await page.goto(`/projects/${projectId}/overview`);
    await expect(page.getByText(/exported the project \(pdf\)/i)).toBeVisible();
  });

  test('exports a story bible of the chosen parts', async () => {
    await page.goto(`/projects/${projectId}/world`);
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Export story bible' });
    await dialog.getByRole('checkbox', { name: 'Maps' }).uncheck();
    await dialog.getByRole('radio', { name: 'PDF' }).check();
    await dialog.getByLabel('Page size').selectOption('a5');
    const download = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Download' }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe('the-salt-road-story-bible.pdf');
    // The embedded font travels with the file.
    expect((await readFile(await file.path())).toString('latin1')).toContain('Literata');
    await expect(dialog).toBeHidden();
  });

  test('duplicates and then deletes a project', async () => {
    await page.goto('/library');
    await page.getByRole('button', { name: 'Actions for The Salt Road' }).click();
    await page.getByRole('menuitem', { name: 'Duplicate' }).click();
    await expect(page.getByRole('article', { name: 'The Salt Road (Copy)' })).toBeVisible();
    await page.getByRole('button', { name: 'Actions for The Salt Road (Copy)' }).click();
    await page.getByRole('menuitem', { name: 'Delete permanently' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('textbox').fill('The Salt Road (Copy)');
    await dialog.getByRole('button', { name: 'Delete permanently' }).click();
    await expect(page.getByRole('article', { name: 'The Salt Road (Copy)' })).toBeHidden();
    await expect(page.getByRole('article', { name: 'The Salt Road', exact: true })).toBeVisible();
  });

  test('5. another account cannot see or open the project', async ({ browser }) => {
    const context = await browser.newContext();
    const stranger = await context.newPage();
    await register(stranger, uniqueEmail('stranger'), 'Ben');
    await expect(stranger.getByRole('heading', { name: 'The shelves await' })).toBeVisible();
    for (const path of ['overview', 'write', 'characters', 'maps']) {
      await stranger.goto(`/projects/${projectId}/${path}`);
      await expect(stranger.getByRole('heading', { name: 'This volume is not on your shelves' })).toBeVisible();
    }
    await expect(stranger.locator('body')).not.toContainText('Salt Road');
    await context.close();
  });

  test('resets a forgotten password', async ({ browser }) => {
    const context = await browser.newContext();
    const fresh = await context.newPage();
    await fresh.goto('/auth/forgot-password');
    await fresh.getByLabel('Email').fill(email);
    await fresh.getByRole('button', { name: 'Send reset link' }).click();
    await expect(fresh.getByRole('status')).toContainText('reset link is on its way');
    // Opened on "another device": a browser that never asked for the reset.
    const otherDevice = await browser.newContext();
    const inbox = await otherDevice.newPage();
    await inbox.goto(await emailedLink(email));
    await inbox.getByRole('button', { name: 'Continue' }).click();
    await inbox.getByLabel('New password', { exact: true }).fill('A different phrase 2');
    await inbox.getByLabel('Repeat new password').fill('A different phrase 2');
    await inbox.getByRole('button', { name: 'Save new password' }).click();
    await expect(inbox.getByText('Your password has been changed.')).toBeVisible();
    await otherDevice.close();
    await context.close();

    const again = await browser.newContext();
    const login = await again.newPage();
    await signIn(login, email, PASSWORD);
    await expect(login.getByRole('alert')).toContainText('do not match');
    await signIn(login, email, 'A different phrase 2');
    await expect(login.getByRole('heading', { name: 'The Catalogue' })).toBeVisible();
    await again.close();
  });
});
