import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { createProject, manuscript, PASSWORD, register, saveStatus, signIn, uniqueEmail, watchErrors } from './helpers';

test('writing tools: find and replace, chapter management, versions, focus and import', async ({ page }) => {
  const errors = watchErrors(page);
  await register(page, uniqueEmail('tools'));
  const id = await createProject(page, 'Tools');
  await page.goto(`/projects/${id}/write`);
  await page.getByRole('button', { name: 'Start chapter one' }).click();
  await manuscript(page).click();
  await page.keyboard.type('The lamp was lit. The lamp went out.');
  await expect(saveStatus(page)).toContainText('Saved');

  await page.getByRole('button', { name: 'Notes' }).click();
  const inspector = page.getByRole('complementary', { name: 'Chapter inspector' });
  await inspector.getByLabel('Checkpoint name').fill('Before lanterns');
  await inspector.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(inspector.getByRole('button', { name: /Before lanterns/ })).toBeVisible();

  await page.getByRole('button', { name: 'Find and replace' }).click();
  await page.getByRole('textbox', { name: 'Find', exact: true }).fill('lamp');
  await expect(page.getByText('1 of 2')).toBeVisible();
  await page.getByRole('textbox', { name: 'Replace with' }).fill('lantern');
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await expect(manuscript(page)).toHaveText('The lantern was lit. The lantern went out.');
  await page.getByRole('button', { name: 'Close find' }).click();
  await expect(saveStatus(page)).toContainText('Saved');

  await inspector.getByRole('button', { name: /Before lanterns/ }).click();
  await page.getByRole('button', { name: 'Restore this version' }).click();
  await page.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(manuscript(page)).toHaveText('The lamp was lit. The lamp went out.');
  await page.reload();
  await expect(manuscript(page)).toHaveText('The lamp was lit. The lamp went out.');
  // Each chapter has its own history: undo must never bring in another chapter's text.
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await expect(page).not.toHaveURL(/write$/);
  await expect(page.getByRole('list', { name: 'Chapters in order' }).getByRole('listitem')).toHaveCount(2);
  await expect(page.getByTestId('word-count')).toContainText('0 words');
  await manuscript(page).click();
  await page.keyboard.press('Control+z');
  await expect(manuscript(page)).toHaveText('');

  await page.getByRole('button', { name: 'Focus', exact: true }).click();
  await expect(page.getByRole('complementary', { name: 'Chapter navigator' })).toBeHidden();
  await page.getByRole('button', { name: 'Leave focus' }).click();

  const chapters = page.getByRole('list', { name: 'Chapters in order' }).getByRole('listitem');
  await page.getByRole('button', { name: 'Chapter 1 actions' }).click();
  await page.getByRole('menuitem', { name: 'Duplicate' }).click();
  await expect(chapters).toHaveCount(3);
  await expect(chapters.nth(1)).toContainText('(copy)');
  await page.getByRole('button', { name: 'Chapter 2 actions' }).click();
  await page.getByRole('menuitem', { name: 'Move up' }).click();
  await expect(chapters.first()).toContainText('(copy)');
  await page.getByRole('button', { name: 'Chapter 1 actions' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Delete chapter' }).click();
  await expect(chapters).toHaveCount(2);
  await expect(chapters.first()).not.toContainText('(copy)');

  // Round-trip through a real Word file.
  await chapters.first().getByRole('button').first().click();
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download' }).click();
  const docx = await readFile(await (await download).path());
  await page.getByRole('button', { name: 'Import a manuscript' }).click();
  const dialog = page.getByRole('dialog', { name: 'Import a manuscript' });
  await dialog.getByLabel('Manuscript file').setInputFiles({ name: 'draft.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: docx });
  await expect(dialog).toContainText('The lamp was lit.');
  await dialog.getByRole('button', { name: /^Import \d/ }).click();
  await expect(dialog).toBeHidden();
  await expect(chapters).not.toHaveCount(2);
  expect(errors).toEqual([]);
});

test('imports work from the first prototype without deleting the original, then closes the account', async ({ page }) => {
  const email = uniqueEmail('legacy');
  await register(page, email);
  const legacy = {
    currentBookId: null,
    books: [{
      id: 'old-1', title: 'From the Attic', genre: 'Fantasy', synopsis: 'Old draft', targetWordCount: 50000,
      characters: [{ id: 'c1', name: 'Iris', species: 'Human', role: 'protagonist', traits: ['brave', 'quiet'], strengths: [], flaws: [], backstory: 'Born at sea.', arc: { start: 'Afraid', middle: '', end: 'Sure' }, relationships: [] }],
      scenes: [{ id: 's1', title: 'Departure', description: '', chapter: 1, order: 1, characters: ['c1'], location: 'Dock', notes: '', status: 'draft' }],
      plotPoints: [], worldElements: [{ id: 'w1', name: 'The Glass', category: 'magic', description: 'Shows tides.', details: { Age: 'old' }, relatedElements: [] }],
      chapters: [{ id: 'h1', number: 1, title: 'Salt', content: '<p>One two <strong>three</strong></p>', wordCount: 3, status: 'draft', scenes: [], lastModified: '2026-01-01' }],
      maps: [{ name: 'Old map', canvasJson: '{"marks":[{"type":"landmark","x":100,"y":100,"text":"Cove"}],"lines":[]}' }],
    }],
  };
  await page.evaluate((value) => localStorage.setItem('story-weavers.v1', value), JSON.stringify(legacy));
  await page.reload();
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.getByRole('article', { name: 'From the Attic' })).toContainText('3 words');
  expect(await page.evaluate(() => localStorage.getItem('story-weavers.v1'))).toBe(JSON.stringify(legacy));
  await page.reload();
  await expect(page.getByRole('button', { name: 'Import', exact: true })).toBeHidden();

  await page.getByRole('link', { name: 'From the Attic' }).last().click();
  await expect(page.getByTestId('overview-words')).toHaveText('3');
  const base = page.url().replace(/\/overview$/, '');
  await page.goto(`${base}/characters`);
  await expect(page.getByLabel('Character name')).toHaveValue('Iris');
  await page.goto(`${base}/world`);
  await expect(page.getByRole('button', { name: /The Glass/ })).toBeVisible();
  await page.goto(`${base}/maps`);
  await expect(page.getByRole('region', { name: 'Elements' })).toContainText('Cove');

  await page.goto('/account');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export everything (JSON)' }).click();
  const exported = JSON.parse(await readFile(await (await download).path(), 'utf8'));
  expect(exported.projects[0].chapters[0].content_text).toContain('One two three');

  await page.getByRole('button', { name: 'Delete my account' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete your account' });
  await dialog.getByLabel('Your password').fill(PASSWORD);
  await dialog.getByLabel('Type DELETE to confirm').fill('DELETE');
  await dialog.getByRole('button', { name: 'Delete everything' }).click();
  await expect(page.getByRole('heading', { name: /quiet house/ })).toBeVisible();
  await signIn(page, email);
  await expect(page.getByRole('alert')).toContainText('do not match');
});
