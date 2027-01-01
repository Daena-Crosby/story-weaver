import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { asService, asUser, createDatabase, deleteAuthUser, type Claims } from '../../scripts/db';
import { countWords } from '../../src/lib/wordCount';
import { docToText, textToDoc, type Doc } from '../../src/lib/doc';

let db: PGlite;

async function createUser(email: string): Promise<Claims> {
  const { rows } = await db.query<{ id: string }>(`insert into auth.users (email) values ($1) returning id`, [email]);
  return { sub: rows[0]!.id, email };
}

async function sql<T = Record<string, unknown>>(user: Claims | null, text: string, params: unknown[] = []): Promise<T[]> {
  return asUser(db, user, async (tx) => (await tx.query<T>(text, params)).rows);
}

async function one<T = Record<string, unknown>>(user: Claims | null, text: string, params: unknown[] = []): Promise<T> {
  const rows = await sql<T>(user, text, params);
  if (!rows[0]) throw new Error(`No row for: ${text}`);
  return rows[0];
}

type Fixture = Record<string, string>;

async function buildProject(user: Claims, title: string): Promise<Fixture> {
  const f: Fixture = {};
  const id = async (text: string, params: unknown[]) => (await one<{ id: string }>(user, text, params)).id;
  f.project = await id(`insert into projects (title, genre) values ($1, 'Fantasy') returning id`, [title]);
  f.chapter = await id(`insert into chapters (project_id, title, content_doc) values ($1, 'One', $2) returning id`,
    [f.project, textToDoc(`${title} lighthouse secret words here`)]);
  f.version = await id(`select create_chapter_version($1, 'first') as id`, [f.chapter]);
  f.alice = await id(`insert into characters (project_id, name, tags) values ($1, $2, '{keeper}') returning id`, [f.project, `${title} Alice`]);
  f.bram = await id(`insert into characters (project_id, name) values ($1, 'Bram') returning id`, [f.project]);
  f.relationship = await id(`insert into character_relationships (project_id, source_character_id, target_character_id, relationship_type) values ($1, $2, $3, 'sibling') returning id`, [f.project, f.alice, f.bram]);
  f.category = await id(`select id from world_categories where project_id = $1 and slug = 'geography'`, [f.project]);
  f.entry = await id(`insert into world_entries (project_id, category_id, name) values ($1, $2, 'Saltmarsh') returning id`, [f.project, f.category]);
  f.entry2 = await id(`insert into world_entries (project_id, category_id, name) values ($1, $2, 'Causeway') returning id`, [f.project, f.category]);
  f.link = await id(`insert into world_entry_links (project_id, source_entry_id, target_entry_id) values ($1, $2, $3) returning id`, [f.project, f.entry, f.entry2]);
  f.scene = await id(`insert into scenes (project_id, chapter_id, title, pov_character_id, location_entry_id) values ($1, $2, 'Arrival', $3, $4) returning id`, [f.project, f.chapter, f.alice, f.entry]);
  await sql(user, `insert into scene_characters (scene_id, character_id, project_id) values ($1, $2, $3)`, [f.scene, f.alice, f.project]);
  f.milestone = await id(`insert into character_arc_milestones (project_id, character_id, title, linked_scene_id) values ($1, $2, 'Doubt', $3) returning id`, [f.project, f.alice, f.scene]);
  f.plot = await id(`insert into plot_points (project_id, title) values ($1, 'The letter') returning id`, [f.project]);
  await sql(user, `insert into plot_point_scenes (plot_point_id, scene_id, project_id) values ($1, $2, $3)`, [f.plot, f.scene, f.project]);
  f.reference = await id(`insert into entity_references (project_id, source_type, source_id, target_type, target_id) values ($1, 'character', $2, 'world_entry', $3) returning id`, [f.project, f.alice, f.entry]);
  f.map = await id(`insert into maps (project_id, title, document) values ($1, 'Coast', $2) returning id`,
    [f.project, { elements: [{ id: 'm1', linkedEntryId: f.entry }] }]);
  await asService(db, async (tx) => {
    await tx.query(`insert into assets (owner_id, project_id, bucket, object_path, mime_type, size_bytes, checksum, source)
      values ($1, $2, 'world-art', $3, 'image/png', 10, 'x', 'upload')`, [user.sub, f.project, `${user.sub}/${f.project}/a.png`]);
    await tx.query(`insert into ai_jobs (owner_id, project_id, feature, provider, model_id, prompt_version, request_hash, idempotency_key)
      values ($1, $2, 'names', 'fixture', 'm', 'v1', 'h', gen_random_uuid())`, [user.sub, f.project]);
  });
  // A second content change records a writing session for this user.
  await sql(user, `select save_chapter($1, 1, $2)`, [f.chapter, textToDoc(`${title} lighthouse secret words here again`)]);
  return f;
}

const projectTables = ['chapters', 'chapter_versions', 'characters', 'character_relationships', 'character_arc_milestones',
  'scenes', 'scene_characters', 'plot_points', 'plot_point_scenes', 'world_categories', 'world_entries', 'world_entry_links',
  'entity_references', 'maps', 'assets', 'writing_sessions', 'activity_events', 'ai_jobs'];

let ann: Claims;
let ben: Claims;
let annData: Fixture;
let benData: Fixture;

beforeAll(async () => {
  db = await createDatabase();
  ann = await createUser('ann@example.test');
  ben = await createUser('ben@example.test');
  annData = await buildProject(ann, 'Ann');
  benData = await buildProject(ben, 'Ben');
});

afterAll(async () => { await db.close(); });

describe('row level security', () => {
  it('creates a profile for each new auth user', async () => {
    expect(await sql(ann, 'select id from profiles')).toEqual([{ id: ann.sub }]);
  });

  it('takes the display name from email sign-up or from a sign-in provider', async () => {
    for (const [email, meta, expected] of [
      ['typed@example.test', { display_name: 'Ada', full_name: 'Ignored' }, 'Ada'],
      ['google@example.test', { full_name: 'Grace Hopper', name: 'Grace' }, 'Grace Hopper'],
      ['microsoft@example.test', { name: 'Katherine' }, 'Katherine'],
    ] as const) {
      const { rows } = await db.query<{ id: string }>('insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id', [email, meta]);
      const profile = await db.query<{ display_name: string }>('select display_name from profiles where id = $1', [rows[0]!.id]);
      expect(profile.rows[0]!.display_name).toBe(expected);
    }
  });

  it.each(projectTables)('%s: another user cannot read, change or delete rows', async (table) => {
    const own = await sql<{ n: number }>(ann, `select count(*)::int as n from ${table} where project_id = $1`, [annData.project]);
    expect(own[0]!.n, `fixture should populate ${table}`).toBeGreaterThan(0);

    const foreign = await sql<{ n: number }>(ben, `select count(*)::int as n from ${table} where project_id = $1`, [annData.project]);
    expect(foreign[0]!.n).toBe(0);

    for (const statement of [`update ${table} set project_id = project_id where project_id = $1 returning 1`,
      `delete from ${table} where project_id = $1 returning 1`]) {
      const touched = await sql(ben, statement, [annData.project]).catch(() => []);
      expect(touched).toEqual([]);
    }
    const after = await db.query<{ n: number }>(`select count(*)::int as n from ${table} where project_id = $1`, [annData.project]);
    expect(after.rows[0]!.n).toBe(own[0]!.n);
  });

  it('hides projects, summaries, series and profiles from other users and anonymous callers', async () => {
    expect(await sql(ben, 'select id from projects where id = $1', [annData.project])).toEqual([]);
    expect(await sql(ben, 'select * from project_summaries where project_id = $1', [annData.project])).toEqual([]);
    expect(await sql(ben, 'select * from profiles where id = $1', [ann.sub])).toEqual([]);
    expect(await sql(ben, `update projects set title = 'taken' where id = $1 returning 1`, [annData.project])).toEqual([]);
    await expect(sql(null, 'select id from projects')).rejects.toThrow(/permission denied/);
    await expect(sql(null, `select search_workspace('lighthouse')`)).rejects.toThrow(/permission denied/);
  });

  it('rejects inserting into another user\'s project or claiming their ownership', async () => {
    await expect(sql(ben, `insert into chapters (project_id) values ($1)`, [annData.project])).rejects.toThrow(/row-level security/);
    await expect(sql(ben, `insert into characters (project_id, name) values ($1, 'x')`, [annData.project])).rejects.toThrow(/row-level security/);
    await expect(sql(ben, `insert into projects (owner_id, title) values ($1, 'x')`, [ann.sub])).rejects.toThrow(/row-level security/);
  });

  it('keeps privileged tables and functions away from clients', async () => {
    await expect(sql(ann, `insert into activity_events (owner_id, project_id, event_type, entity_type) values ($1, $2, 'created', 'x')`, [ann.sub, annData.project])).rejects.toThrow(/permission denied/);
    await expect(sql(ann, `insert into assets (project_id, bucket, object_path, mime_type, size_bytes, checksum, source) values ($1, 'world-art', 'z', 'image/png', 1, 'x', 'upload')`, [annData.project])).rejects.toThrow(/permission denied/);
    await expect(sql(ann, `update ai_jobs set status = 'succeeded'`)).rejects.toThrow(/permission denied/);
    await expect(sql(ann, `select consume_rate_limit('x', 1, 60)`)).rejects.toThrow(/permission denied/);
  });

  it('rejects links that cross projects, even between a user\'s own projects', async () => {
    const other = await one<{ id: string }>(ann, `insert into projects (title) values ('Second') returning id`);
    await expect(sql(ann, `insert into scenes (project_id, title, chapter_id) values ($1, 's', $2)`, [other.id, annData.chapter])).rejects.toThrow(/foreign key/);
    await expect(sql(ben, `insert into scene_characters (scene_id, character_id, project_id) values ($1, $2, $3)`, [benData.scene, annData.alice, benData.project])).rejects.toThrow(/foreign key/);
    await expect(sql(ben, `insert into entity_references (project_id, source_type, source_id, target_type, target_id) values ($1, 'scene', $2, 'character', $3)`, [benData.project, benData.scene, annData.alice])).rejects.toThrow(/does not exist/);
    await sql(ann, 'delete from projects where id = $1', [other.id]);
  });

  it('requires aal2 once a second factor is verified', async () => {
    const carol = await createUser('carol@example.test');
    await sql(carol, `insert into projects (title) values ('Hidden')`);
    await db.query(`insert into auth.mfa_factors (user_id, status) values ($1, 'verified')`, [carol.sub]);
    expect(await sql(carol, 'select id from projects')).toEqual([]);
    expect(await sql({ ...carol, aal: 'aal2' }, 'select id from projects')).toHaveLength(1);
  });
});

describe('storage policies', () => {
  it('limits objects to the owner\'s folder and projects', async () => {
    const insert = `insert into storage.objects (bucket_id, name) values ('world-art', $1) returning id`;
    await expect(sql(ann, insert, [`${ann.sub}/${annData.project}/b.png`])).resolves.toHaveLength(1);
    await expect(sql(ben, insert, [`${ann.sub}/${annData.project}/c.png`])).rejects.toThrow(/row-level security/);
    await expect(sql(ben, insert, [`${ben.sub}/${annData.project}/c.png`])).rejects.toThrow(/row-level security/);
    expect(await sql(ben, `select * from storage.objects where name like $1`, [`${ann.sub}/%`])).toEqual([]);
    const buckets = await db.query(`select id from storage.buckets where public`);
    expect(buckets.rows).toEqual([]);
  });

  const put = (user: Claims, bucket: string, name: string) => sql(user, `insert into storage.objects (bucket_id, name) values ($1, $2) returning id`, [bucket, name]);

  it('accepts uploads only into the image buckets', async () => {
    for (const bucket of ['exports', 'manuscript-attachments']) {
      await expect(put(ann, bucket, `${ann.sub}/${annData.project}/payload.exe`)).rejects.toThrow(/row-level security/);
    }
  });

  it('will not let another file take the place of one that passed inspection', async () => {
    const path = `${ann.sub}/${annData.project}/a.png`; // registered as an asset by the fixture
    await expect(put(ann, 'world-art', path)).rejects.toThrow(/row-level security/);
  });

  it('stops an account at its file count and size limits', async () => {
    const hoarder = await createUser('hoarder@example.test');
    const project = await one<{ id: string }>(hoarder, `insert into projects (title) values ('Full') returning id`);
    const path = (n: string) => `${hoarder.sub}/${project.id}/${n}.png`;
    await db.query(`insert into storage.objects (bucket_id, name) select 'world-art', $1 || i from generate_series(1, 499) i`, [`${hoarder.sub}/${project.id}/n`]);
    await expect(put(hoarder, 'world-art', path('last'))).resolves.toHaveLength(1);
    await expect(put(hoarder, 'world-art', path('over'))).rejects.toThrow(/row-level security/);
    await db.query('delete from storage.objects where name like $1', [`${hoarder.sub}/%`]);
    await db.query(`insert into storage.objects (bucket_id, name, metadata) values ('world-art', $1, '{"size": 262144000}')`, [path('huge')]);
    await expect(put(hoarder, 'world-art', path('after'))).rejects.toThrow(/row-level security/);
  });
});

describe('abuse limits', () => {
  it('rate-limits search per account', async () => {
    const busy = await createUser('searcher@example.test');
    const search = () => sql(busy, `select * from search_workspace('lamp')`);
    await db.query(`insert into rate_limits (key, window_start, hits) values ($1, to_timestamp(floor(extract(epoch from now()) / 60) * 60), 119)`, [`search:${busy.sub}`]);
    await expect(search()).resolves.toEqual([]);
    await expect(search()).rejects.toThrow(/Too many requests/);
    await expect(sql(ben, `select * from search_workspace('lamp')`)).resolves.toBeDefined();
  });

  it('rate-limits project duplication and notification set-up', async () => {
    const busy = await createUser('copier@example.test');
    const fill = (action: string, seconds: number, hits: number) => db.query(
      `insert into rate_limits (key, window_start, hits) values ($1, to_timestamp(floor(extract(epoch from now()) / $2) * $2), $3)`, [`${action}:${busy.sub}`, seconds, hits]);
    await fill('duplicate', 3600, 20);
    await fill('push', 3600, 30);
    const project = await one<{ id: string }>(busy, `insert into projects (title) values ('Once') returning id`);
    await expect(sql(busy, 'select duplicate_project($1)', [project.id])).rejects.toThrow(/Too many requests/);
    await expect(sql(busy, `select save_push_subscription('https://fcm.googleapis.com/x', 'k', 'a')`)).rejects.toThrow(/Too many requests/);
  });

  it('refuses oversized records', async () => {
    const huge = 'x'.repeat(600_000);
    await expect(sql(ann, `update characters set profile = jsonb_build_object('history', $2::text) where id = $1`, [annData.alice, huge])).rejects.toThrow(/check constraint/);
    await expect(sql(ann, `update profiles set preferences = jsonb_build_object('note', $2::text) where id = $1`, [ann.sub, huge])).rejects.toThrow(/check constraint/);
    await expect(sql(ann, `update characters set tags = array[$2::text] where id = $1`, [annData.alice, huge])).rejects.toThrow(/check constraint/);
  });

  it('keeps the unused prototype table closed', async () => {
    await expect(sql(ann, 'select * from books')).rejects.toThrow(/permission denied/);
  });
});

describe('manuscript persistence', () => {
  it('counts words the same way on the client and the server', async () => {
    const samples = ['One two three', 'word—word and en–dash', "It's a well-known fact.", '  spaced   out \u00A0 text ', '— * * * —', 'Ünïcode café 42 ❦', ''];
    for (const sample of samples) {
      const doc: Doc = { type: 'doc', content: [{ type: 'paragraph', content: sample ? [{ type: 'text', text: sample }] : [] },
        { type: 'blockquote', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'tail' }] }] }] };
      const row = await one<{ word_count: number; content_text: string }>(ann,
        `insert into chapters (project_id, content_doc) values ($1, $2) returning word_count, content_text`, [annData.project, doc]);
      expect(row.content_text).toBe(docToText(doc));
      expect(row.word_count, sample).toBe(countWords(docToText(doc)));
    }
  });

  it('ignores client-supplied counts', async () => {
    const row = await one<{ word_count: number }>(ann, `insert into chapters (project_id, content_doc, word_count) values ($1, $2, 999999) returning word_count`, [annData.project, textToDoc('just three words')]);
    expect(row.word_count).toBe(3);
  });

  it('refuses a stale save, keeps the newer text and accepts a repeated save', async () => {
    const chapter = await one<{ id: string; revision: number }>(ann, `insert into chapters (project_id) values ($1) returning id, revision`, [annData.project]);
    const save = async (revision: number, text: string) => (await one<{ r: { status: string; revision: number; content_doc?: Doc } }>(ann,
      'select save_chapter($1, $2, $3) as r', [chapter.id, revision, textToDoc(text)])).r;

    const first = await save(chapter.revision, 'from the desktop');
    expect(first).toMatchObject({ status: 'saved', revision: 2 });
    const stale = await save(chapter.revision, 'from the laptop');
    expect(stale.status).toBe('conflict');
    expect(docToText(stale.content_doc)).toBe('from the desktop\n');
    expect(await save(chapter.revision, 'from the desktop')).toMatchObject({ status: 'saved', revision: 2 });
    await expect(sql(ben, 'select save_chapter($1, 2, $2)', [chapter.id, textToDoc('intruder')])).rejects.toThrow(/Chapter not found/);
  });

  it('snapshots existing text before overwriting and restores it as a new revision', async () => {
    const chapter = await one<{ id: string }>(ann, `insert into chapters (project_id, content_doc) values ($1, $2) returning id`, [annData.project, textToDoc('original prose')]);
    await sql(ann, 'select save_chapter($1, 1, $2)', [chapter.id, textToDoc('rewritten prose')]);
    const [snapshot] = await sql<{ id: string; kind: string; content_text: string }>(ann, 'select id, kind, content_text from chapter_versions where chapter_id = $1', [chapter.id]);
    expect(snapshot).toMatchObject({ kind: 'auto', content_text: 'original prose\n' });
    const { r } = await one<{ r: { status: string; revision: number } }>(ann, 'select restore_chapter_version($1, 2) as r', [snapshot!.id]);
    expect(r).toMatchObject({ status: 'saved', revision: 3 });
    const versions = await sql<{ kind: string }>(ann, 'select kind from chapter_versions where chapter_id = $1 order by version_number', [chapter.id]);
    expect(versions.map((v) => v.kind)).toEqual(['auto', 'pre-restore']);
    await expect(sql(ann, `update chapter_versions set label = 'edited'`)).rejects.toThrow(/permission denied/);
  });

  it('records writing sessions from real edits', async () => {
    const rows = await sql<{ words_added: number }>(ann, 'select words_added from writing_sessions where chapter_id = $1', [annData.chapter]);
    expect(rows).toEqual([{ words_added: 1 }]);
  });

  it('reorders only when the whole list is supplied', async () => {
    const project = await one<{ id: string }>(ann, `insert into projects (title) values ('Order') returning id`);
    const ids: string[] = [];
    for (const title of ['a', 'b', 'c']) ids.push((await one<{ id: string }>(ann, 'insert into chapters (project_id, title) values ($1, $2) returning id', [project.id, title])).id);
    await sql(ann, `select reorder_items('chapters', $1, $2)`, [project.id, [ids[2], ids[0], ids[1]]]);
    const ordered = await sql<{ title: string; number: number }>(ann, 'select title, number from chapters where project_id = $1 order by sort_order', [project.id]);
    expect(ordered).toEqual([{ title: 'c', number: 1 }, { title: 'a', number: 2 }, { title: 'b', number: 3 }]);
    await expect(sql(ben, `select reorder_items('chapters', $1, $2)`, [project.id, ids])).rejects.toThrow();
    await expect(sql(ann, `select reorder_items('profiles', $1, $2)`, [project.id, ids])).rejects.toThrow(/Unsupported/);
  });
});

describe('project operations', () => {
  it('seeds speculative categories only for speculative genres', async () => {
    const romance = await one<{ id: string }>(ann, `insert into projects (title, genre) values ('Romance', 'Romance') returning id`);
    const slugs = (await sql<{ slug: string }>(ann, 'select slug from world_categories where project_id = $1', [romance.id])).map((c) => c.slug);
    expect(slugs).toContain('customs');
    expect(slugs).not.toContain('magic-systems');
    await sql(ann, 'delete from projects where id = $1', [romance.id]);
  });

  it('deep-copies a project and remaps every internal link', async () => {
    const { r } = await one<{ r: { project_id: string; assets: unknown[] } }>(ann, 'select duplicate_project($1) as r', [annData.project]);
    const copy = r.project_id;
    for (const table of ['chapters', 'characters', 'character_relationships', 'character_arc_milestones', 'scenes', 'scene_characters',
      'plot_points', 'plot_point_scenes', 'world_categories', 'world_entries', 'world_entry_links', 'entity_references', 'maps']) {
      const counts = await one<{ a: number; b: number }>(ann,
        `select (select count(*) from ${table} where project_id = $1)::int as a, (select count(*) from ${table} where project_id = $2)::int as b`, [annData.project, copy]);
      expect(counts.b, table).toBe(counts.a);
    }
    const scene = await one<{ chapter_id: string; pov_character_id: string; location_entry_id: string }>(ann, 'select * from scenes where project_id = $1', [copy]);
    expect(scene.chapter_id).not.toBe(annData.chapter);
    expect(scene.pov_character_id).not.toBe(annData.alice);
    const map = await one<{ document: { elements: { linkedEntryId: string }[] } }>(ann, 'select document from maps where project_id = $1', [copy]);
    expect(map.document.elements[0]!.linkedEntryId).toBe(scene.location_entry_id);
    await expect(sql(ben, 'select duplicate_project($1)', [annData.project])).rejects.toThrow(/Project not found/);
    await sql(ann, 'delete from projects where id = $1', [copy]);
    const orphans = await db.query<{ n: number }>('select count(*)::int as n from entity_references where project_id = $1', [copy]);
    expect(orphans.rows[0]!.n).toBe(0);
  });

  it('reassigns a character\'s links before deleting', async () => {
    const id = async (name: string) => (await one<{ id: string }>(ann, 'insert into characters (project_id, name) values ($1, $2) returning id', [annData.project, name])).id;
    const old = await id('Old');
    const heir = await id('Heir');
    const scene = await one<{ id: string }>(ann, `insert into scenes (project_id, title, pov_character_id) values ($1, 'x', $2) returning id`, [annData.project, old]);
    await sql(ann, 'insert into scene_characters (scene_id, character_id, project_id) values ($1, $2, $3)', [scene.id, old, annData.project]);
    await sql(ann, `insert into character_relationships (project_id, source_character_id, target_character_id, relationship_type) values ($1, $2, $3, 'friend'), ($1, $2, $4, 'rival')`, [annData.project, old, annData.bram, heir]);
    await sql(ann, 'select delete_character($1, $2)', [old, heir]);
    expect(await one(ann, 'select pov_character_id from scenes where id = $1', [scene.id])).toEqual({ pov_character_id: heir });
    expect(await sql(ann, 'select character_id from scene_characters where scene_id = $1', [scene.id])).toEqual([{ character_id: heir }]);
    expect(await sql(ann, 'select relationship_type, target_character_id from character_relationships where source_character_id = $1', [heir]))
      .toEqual([{ relationship_type: 'friend', target_character_id: annData.bram }]);
  });

  it('searches only the caller\'s records and supports partial words', async () => {
    const mine = await sql<{ entity_type: string; project_id: string }>(ann, `select * from search_workspace('light')`);
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.map((r) => r.project_id)).not.toContain(benData.project);
    expect(await sql(ben, `select * from search_workspace('Ann')`)).toEqual([]);
    expect(await sql(ann, `select * from search_workspace(''' ) | & :*')`)).toEqual([]);
    const keeper = await sql<{ entity_type: string }>(ann, `select entity_type from search_workspace('keeper', $1)`, [annData.project]);
    expect(keeper).toEqual([{ entity_type: 'character' }]);
  });

  it('logs activity without letting clients write it, and throttles autosave noise', async () => {
    await sql(ann, 'select save_chapter($1, revision, $2) from chapters where id = $1', [annData.chapter, textToDoc('third')]);
    await sql(ann, 'select save_chapter($1, revision, $2) from chapters where id = $1', [annData.chapter, textToDoc('fourth')]);
    const events = await sql(ann, `select event_type from activity_events where entity_id = $1`, [annData.chapter]);
    expect(events).toEqual([{ event_type: 'created' }]);
    await sql(ann, `select log_export($1, 'docx')`, [annData.project]);
    await expect(sql(ben, `select log_export($1, 'docx')`, [annData.project])).rejects.toThrow(/Project not found/);
  });

  it('limits request rates per window', async () => {
    const hit = () => asService(db, async (tx) => (await tx.query<{ ok: boolean }>(`select consume_rate_limit('t', 2, 3600) as ok`)).rows[0]!.ok);
    expect([await hit(), await hit(), await hit()]).toEqual([true, true, false]);
  });

  it('removes everything when the account is deleted', async () => {
    const dan = await createUser('dan@example.test');
    await buildProject(dan, 'Dan');
    await sql(dan, `insert into reminder_settings (user_id, enabled) values ($1, true)`, [dan.sub]);
    await sql(dan, `select save_push_subscription('https://fcm.googleapis.com/fcm/send/dan', 'k', 'a')`);
    await deleteAuthUser(db, dan.sub);
    for (const table of ['projects', 'profiles', 'writing_sessions', 'activity_events', 'ai_jobs', 'assets', 'reminder_settings', 'push_subscriptions', 'daily_word_totals']) {
      const column = table === 'profiles' ? 'id' : ['writing_sessions', 'reminder_settings', 'push_subscriptions', 'daily_word_totals'].includes(table) ? 'user_id' : 'owner_id';
      const { rows } = await db.query<{ n: number }>(`select count(*)::int as n from ${table} where ${column} = $1`, [dan.sub]);
      expect(rows[0]!.n, table).toBe(0);
    }
  });
});

describe('daily word goal reminders', () => {
  type Due = { user_id: string; remaining: number; endpoint: string };
  const claim = (at: string) => asService(db, async (tx) => (await tx.query<Due>('select * from claim_due_reminders($1)', [at])).rows);
  let number = 0;

  async function writer(options: { zone?: string; at?: string; goal?: number; words?: Record<string, number>; enabled?: boolean } = {}) {
    const user = await createUser(`reminded${(number += 1)}@example.test`);
    await sql(user, `update profiles set timezone = $2, preferences = jsonb_build_object('dailyGoal', $3::int) where id = $1`, [user.sub, options.zone ?? 'UTC', options.goal ?? 500]);
    await sql(user, `insert into reminder_settings (user_id, enabled, remind_at) values ($1, $2, $3)`, [user.sub, options.enabled ?? true, options.at ?? '19:00']);
    await sql(user, `select save_push_subscription($1, 'key', 'auth')`, [`https://updates.push.services.mozilla.com/wpush/v2/${number}`]);
    for (const [date, words] of Object.entries(options.words ?? {})) {
      await db.query('insert into daily_word_totals (user_id, local_date, words) values ($1, $2, $3)', [user.sub, date, words]);
    }
    return user;
  }
  const dueFor = async (user: Claims, at: string) => (await claim(at)).filter((row) => row.user_id === user.sub);

  beforeAll(async () => { await db.exec('delete from reminder_settings'); });

  it('reminds once, after the chosen local time, only while the goal is unmet', async () => {
    const short = await writer({ zone: 'America/New_York', words: { '2030-03-05': 120 } });
    const done = await writer({ zone: 'America/New_York', words: { '2030-03-05': 500 } });
    const off = await writer({ zone: 'America/New_York', enabled: false });
    const noGoal = await writer({ zone: 'America/New_York', goal: 0 });
    // 18:59 in New York is 23:59 UTC.
    expect(await claim('2030-03-05T23:59:00Z')).toEqual([]);
    const sent = await claim('2030-03-06T00:00:00Z');
    expect(sent.map((r) => [r.user_id, r.remaining])).toEqual([[short.sub, 380]]);
    expect(await claim('2030-03-06T00:15:00Z')).toEqual([]);
    for (const user of [done, off, noGoal]) expect(await dueFor(user, '2030-03-06T00:30:00Z')).toEqual([]);
  });

  it('stops trying an hour after the time, and handles a reminder that crosses midnight', async () => {
    const late = await writer({ at: '12:00' });
    expect(await dueFor(late, '2030-04-01T13:00:00Z')).toEqual([]);

    const nightOwl = await writer({ at: '23:50', words: { '2030-04-01': 100 } });
    // The job runs at 00:05; the reminder belongs to the previous day and its words.
    expect(await dueFor(nightOwl, '2030-04-02T00:05:00Z')).toMatchObject([{ remaining: 400 }]);
    const { rows } = await db.query<{ d: string }>('select local_date::text as d from reminder_deliveries where user_id = $1', [nightOwl.sub]);
    expect(rows).toEqual([{ d: '2030-04-01' }]);
  });

  it('totals words on the writer\'s own calendar day', async () => {
    const user = await createUser('antipodes@example.test');
    await sql(user, `update profiles set timezone = 'Pacific/Kiritimati' where id = $1`, [user.sub]);
    const project = await one<{ id: string }>(user, `insert into projects (title, genre) values ('Far', 'Mystery') returning id`);
    const chapter = await one<{ id: string }>(user, `insert into chapters (project_id) values ($1) returning id`, [project.id]);
    await sql(user, 'select save_chapter($1, 1, $2)', [chapter.id, textToDoc('five words written right here')]);
    const { rows } = await db.query<{ words: number; expected: boolean }>(
      `select words, local_date = (now() at time zone 'Pacific/Kiritimati')::date as expected from daily_word_totals where user_id = $1`, [user.sub]);
    expect(rows).toEqual([{ words: 5, expected: true }]);
  });

  it('accepts only real push services and keeps subscriptions private', async () => {
    const user = await writer();
    for (const endpoint of ['https://evil.example/push', 'http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.evil.example/x', 'https://fcm.googleapis.com@evil.example/x', 'https://169.254.169.254/latest']) {
      await expect(sql(user, `select save_push_subscription($1, 'k', 'a')`, [endpoint])).rejects.toThrow(/violates check constraint/);
    }
    expect(await sql(ben, 'select * from push_subscriptions where user_id = $1', [user.sub])).toEqual([]);
    await expect(sql(user, `insert into push_subscriptions (user_id, endpoint, p256dh, auth_key) values ($1, 'https://fcm.googleapis.com/a', 'k', 'a')`, [user.sub])).rejects.toThrow(/permission denied/);
    await expect(sql(user, 'select * from claim_due_reminders()')).rejects.toThrow(/permission denied/);
    await expect(sql(user, `update profiles set timezone = 'Mars/Olympus' where id = $1`, [user.sub])).rejects.toThrow(/Unknown time zone/);
  });

  it('moves a browser\'s subscription to whoever signed in on it last', async () => {
    const first = await writer();
    const second = await writer();
    const shared = 'https://web.push.apple.com/shared-computer';
    await sql(first, `select save_push_subscription($1, 'k', 'a')`, [shared]);
    await sql(second, `select save_push_subscription($1, 'k', 'a')`, [shared]);
    const { rows } = await db.query<{ user_id: string }>('select user_id from push_subscriptions where endpoint = $1', [shared]);
    expect(rows).toEqual([{ user_id: second.sub }]);
  });
});
