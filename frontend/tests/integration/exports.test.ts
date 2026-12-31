// The app's own export queries, run against the local stack.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { startLocalStack, type LocalStack } from '../../scripts/local-stack';
import type * as ExportData from '../../src/services/exportData';
import type * as Client from '../../src/services/supabase';

let stack: LocalStack;
let data: typeof ExportData;
let supabase: typeof Client.supabase;
let projectId: string;

async function signIn(email: string) {
  const password = 'Quill and ink 1';
  await supabase.auth.signUp({ email, password });
  await fetch(stack.mail.filter((m) => m.to === email).at(-1)!.confirmationUrl, { redirect: 'manual' });
  expect((await supabase.auth.signInWithPassword({ email, password })).error).toBeNull();
}

beforeAll(async () => {
  stack = await startLocalStack({ quiet: true });
  vi.stubEnv('VITE_SUPABASE_URL', stack.url);
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', stack.anonKey);
  data = await import('../../src/services/exportData');
  ({ supabase } = await import('../../src/services/supabase'));
  await signIn('archivist@example.test');
  const project = await supabase.from('projects').insert({ title: 'Long Ledger', genre: 'Mystery' }).select().single();
  projectId = project.data!.id;
});
afterAll(async () => { vi.unstubAllEnvs(); await stack.close(); });

describe('export reads', () => {
  it('returns every row beyond the 1000-row page limit', async () => {
    const chapter = await supabase.from('chapters').insert({ project_id: projectId, title: 'One' }).select().single();
    await stack.db.query(
      `insert into chapter_versions (project_id, chapter_id, version_number, content_doc, kind)
       select $1, $2, 0, '{"type":"doc","content":[]}'::jsonb, 'manual' from generate_series(1, 1205)`, [projectId, chapter.data!.id]);
    const capped = await supabase.from('chapter_versions').select('id').eq('project_id', projectId);
    expect(capped.data).toHaveLength(1000);

    const exported = await data.collectProject(projectId);
    expect(exported.chapter_versions).toHaveLength(1205);
    expect(new Set((exported.chapter_versions as { id: string }[]).map((v) => v.id)).size).toBe(1205);
  });

  it('refuses another account\'s project id', async () => {
    await supabase.auth.signOut();
    await signIn('intruder@example.test');
    await expect(data.collectProject(projectId)).rejects.toThrow('could not be found');
    await expect(data.collectStoryBible(projectId)).rejects.toThrow('could not be found');
  });
});
