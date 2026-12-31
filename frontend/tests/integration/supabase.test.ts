// Runs only against a real Supabase stack (CI sets these variables). Never point it at production:
// it creates accounts and data.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = process.env.VITE_SUPABASE_URL;
const anonKey = process.env.VITE_SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_TEST_SERVICE_KEY;

describe.skipIf(!url || !anonKey || !serviceKey)('isolation on a real Supabase stack', () => {
  const options = { auth: { persistSession: false, autoRefreshToken: false } };
  let admin: SupabaseClient;
  const users: { id: string; db: SupabaseClient }[] = [];
  let projectId: string;
  let chapterId: string;
  let objectPath: string;

  beforeAll(async () => {
    admin = createClient(url!, serviceKey!, options);
    for (const name of ['ann', 'ben']) {
      const email = `${name}.${Date.now()}@example.test`;
      const created = await admin.auth.admin.createUser({ email, password: 'Quill and ink 1', email_confirm: true });
      expect(created.error).toBeNull();
      const db = createClient(url!, anonKey!, options);
      expect((await db.auth.signInWithPassword({ email, password: 'Quill and ink 1' })).error).toBeNull();
      users.push({ id: created.data.user!.id, db });
    }
    const ann = users[0]!;
    projectId = (await ann.db.from('projects').insert({ title: 'Private' }).select().single()).data!.id;
    chapterId = (await ann.db.from('chapters').insert({ project_id: projectId }).select().single()).data!.id;
    objectPath = `${ann.id}/${projectId}/private.png`;
    const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mN89+rJfwAJrQPcDBEkbAAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
    expect((await ann.db.storage.from('world-art').upload(objectPath, new Blob([png], { type: 'image/png' }))).error).toBeNull();
  });

  afterAll(async () => {
    for (const user of users) await admin.auth.admin.deleteUser(user.id);
  });

  it('blocks another account from rows, functions and files', async () => {
    const ben = users[1]!.db;
    for (const table of ['projects', 'chapters', 'activity_events', 'world_categories'] as const) {
      const { data } = await ben.from(table).select('*');
      expect(data, table).toEqual([]);
    }
    expect((await ben.from('projects').update({ title: 'x' }).eq('id', projectId).select()).data).toEqual([]);
    expect((await ben.from('chapters').insert({ project_id: projectId })).error).not.toBeNull();
    expect((await ben.rpc('save_chapter', { p_chapter_id: chapterId, p_expected_revision: 1, p_content_doc: { type: 'doc', content: [] } })).error).not.toBeNull();
    expect((await ben.rpc('duplicate_project', { p_project_id: projectId })).error).not.toBeNull();
    expect((await ben.storage.from('world-art').download(objectPath)).error).not.toBeNull();
    expect((await ben.storage.from('world-art').createSignedUrl(objectPath, 60)).error).not.toBeNull();
  });

  it('closes the gaps that let storage be misused', async () => {
    const ann = users[0]!.db;
    const file = new Blob(['not an image'], { type: 'text/html' });
    for (const bucket of ['exports', 'manuscript-attachments']) {
      expect((await ann.storage.from(bucket).upload(`${users[0]!.id}/${projectId}/page.html`, file)).error, bucket).not.toBeNull();
    }
    // A file of its own: once removed, the same path must not accept a different file.
    const inspected = `${users[0]!.id}/${projectId}/inspected.png`;
    const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mN89+rJfwAJrQPcDBEkbAAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
    expect((await ann.storage.from('world-art').upload(inspected, new Blob([png], { type: 'image/png' }))).error).toBeNull();
    expect((await ann.functions.invoke('asset-finalize', { body: { bucket: 'world-art', path: inspected, projectId } })).error).toBeNull();
    expect((await ann.storage.from('world-art').remove([inspected])).error).toBeNull();
    expect((await ann.storage.from('world-art').upload(inspected, new Blob(['swapped'], { type: 'image/png' }))).error).not.toBeNull();
    expect((await ann.rpc('search_workspace', { p_query: 'little' })).error).toBeNull();
  });

  it('lets the owner work', async () => {
    const ann = users[0]!.db;
    const saved = await ann.rpc('save_chapter', { p_chapter_id: chapterId, p_expected_revision: 1, p_content_doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'three little words' }] }] } });
    expect(saved.data).toMatchObject({ status: 'saved', word_count: 3 });
    expect((await ann.storage.from('world-art').download(objectPath)).error).toBeNull();
    expect((await ann.rpc('duplicate_project', { p_project_id: projectId })).error).toBeNull();
  });
});
