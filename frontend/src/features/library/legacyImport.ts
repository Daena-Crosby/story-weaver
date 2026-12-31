// Moves data written by the first prototype (localStorage) into the relational schema.
// The original entry is never deleted; it is only marked as imported.
import { generateJSON } from '@tiptap/core';
import { blankMap, type MapDocument, type MapElement } from '@shared/mapSchema';
import { editorExtensions } from '../../lib/editorSchema';
import type { Doc } from '../../lib/doc';
import { slugify } from '../../lib/format';
import { createProject } from '../../services/projects';
import { insertRow, listRows } from '../../services/rows';
import { supabase } from '../../services/supabase';
import { unwrap } from '../../services/errors';

export const LEGACY_KEY = 'story-weavers.v1';
const DONE_KEY = 'story-weavers.v1.imported';

type LegacyBook = {
  id: string; title?: string; genre?: string; synopsis?: string; targetWordCount?: number;
  characters?: { id: string; name?: string; age?: number; species?: string; role?: string; traits?: string[]; strengths?: string[]; flaws?: string[]; backstory?: string; arc?: { start?: string; middle?: string; end?: string }; relationships?: { characterId: string; type: string; description?: string }[] }[];
  scenes?: { id: string; title?: string; description?: string; chapter?: number; order?: number; characters?: string[]; location?: string; notes?: string; status?: string }[];
  plotPoints?: { id: string; title?: string; description?: string; type?: string; scenes?: string[] }[];
  worldElements?: { id: string; name?: string; category?: string; description?: string; details?: Record<string, string>; relatedElements?: string[] }[];
  chapters?: { id: string; number?: number; title?: string; content?: string; status?: string; versions?: { content?: string; label?: string }[] }[];
  maps?: { name?: string; canvasJson?: string }[];
};

export function readLegacyBooks(): LegacyBook[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(LEGACY_KEY) ?? 'null') as { books?: LegacyBook[] } | null;
    const imported = new Set<string>(JSON.parse(localStorage.getItem(DONE_KEY) ?? '[]'));
    return (parsed?.books ?? []).filter((book) => book?.id && !imported.has(book.id));
  } catch {
    return [];
  }
}

export const legacyBackup = () => new Blob([localStorage.getItem(LEGACY_KEY) ?? ''], { type: 'application/json' });

const text = (value: unknown, max: number) => String(value ?? '').slice(0, max);
const toDoc = (html: string | undefined) => generateJSON(html || '<p></p>', editorExtensions()) as Doc;

/** The prototype drew on a fixed 900×520 canvas. */
export function convertLegacyMap(canvasJson: string | undefined): MapDocument {
  const document = blankMap(900, 520);
  let raw: { marks?: { type: string; x: number; y: number; text?: string }[]; lines?: { points: string }[] } = {};
  try { raw = JSON.parse(canvasJson || '{}'); } catch { return document; }
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  const at = (x: number, y: number) => ({ x: clamp(x / 900), y: clamp(y / 520) });
  const stamp = new Date().toISOString();
  const base = (layerId: string, name: string) => ({ id: crypto.randomUUID(), layerId, name, z: document.elements.length, style: {}, createdAt: stamp, updatedAt: stamp });
  for (const line of raw.lines ?? []) {
    const points = String(line.points).split(' ').map((pair) => pair.split(',').map(Number)).filter((p) => p.length === 2 && p.every(Number.isFinite)).map(([x, y]) => at(x!, y!));
    if (points.length >= 2) document.elements.push({ ...base('terrain', 'Imported line'), type: 'polyline', kind: 'terrain', points } as MapElement);
  }
  for (const mark of raw.marks ?? []) {
    if (!Number.isFinite(mark.x) || !Number.isFinite(mark.y)) continue;
    const name = text(mark.text || 'Place', 120);
    document.elements.push(mark.type === 'label'
      ? { ...base('labels', name), type: 'label', at: at(mark.x, mark.y), text: name }
      : { ...base('interest', name), type: 'point', at: at(mark.x, mark.y) });
  }
  return document;
}

async function importBook(book: LegacyBook) {
  const project = await createProject({
    title: text(book.title, 200) || 'Untitled', genre: text(book.genre, 80) || 'Other', synopsis: text(book.synopsis, 5000),
    target_word_count: Math.max(0, Math.min(10_000_000, Math.round(book.targetWordCount ?? 80000))),
  });
  const projectId = project.id;
  const ids = new Map<string, string>();
  const chapterByNumber = new Map<number, string>();

  for (const [index, chapter] of [...(book.chapters ?? [])].sort((a, b) => (a.number ?? 0) - (b.number ?? 0)).entries()) {
    const row = await insertRow('chapters', {
      project_id: projectId, number: index + 1, sort_order: index + 1, title: text(chapter.title, 300),
      content_doc: toDoc(chapter.content) as never, status: ['draft', 'revision', 'final'].includes(chapter.status ?? '') ? chapter.status : 'draft',
    });
    chapterByNumber.set(chapter.number ?? index + 1, row.id);
    for (const version of [...(chapter.versions ?? [])].reverse()) {
      unwrap(await supabase.from('chapter_versions').insert({ project_id: projectId, chapter_id: row.id, content_doc: toDoc(version.content) as never, label: text(version.label, 200), kind: 'manual' }));
    }
  }

  for (const character of book.characters ?? []) {
    const row = await insertRow('characters', {
      project_id: projectId, name: text(character.name, 200) || 'Unnamed', role: text(character.role, 80) || 'supporting',
      species: character.species ? text(character.species, 120) : null, age: Number.isFinite(character.age) ? Math.max(0, Math.round(character.age!)) : null,
      profile: {
        personality: (character.traits ?? []).join(', '), history: character.backstory ?? '',
        strengths: (character.strengths ?? []).join(', '), flaws: (character.flaws ?? []).join(', '),
      },
    });
    ids.set(character.id, row.id);
    const arc = [['Beginning', character.arc?.start], ['Middle', character.arc?.middle], ['End', character.arc?.end]] as const;
    for (const [index, [title, description]] of arc.entries()) {
      if (description) await insertRow('character_arc_milestones', { project_id: projectId, character_id: row.id, title, description: text(description, 5000), sequence: index + 1 });
    }
  }
  for (const character of book.characters ?? []) {
    for (const relationship of character.relationships ?? []) {
      const source = ids.get(character.id);
      const target = ids.get(relationship.characterId);
      if (source && target && source !== target) {
        await insertRow('character_relationships', { project_id: projectId, source_character_id: source, target_character_id: target, relationship_type: text(relationship.type, 80) || 'related', description: text(relationship.description, 2000) })
          .catch(() => undefined);
      }
    }
  }

  const categories = await listRows('world_categories', projectId);
  const categoryIds = new Map(categories.map((c) => [c.slug, c.id]));
  for (const element of book.worldElements ?? []) {
    const slug = element.category === 'magic' ? 'magic-systems' : slugify(element.category ?? '') || 'history';
    if (!categoryIds.has(slug)) {
      const name = slug.split('-').map((w) => w[0]!.toUpperCase() + w.slice(1)).join(' ');
      categoryIds.set(slug, (await insertRow('world_categories', { project_id: projectId, name, slug, sort_order: categoryIds.size + 1 })).id);
    }
    const row = await insertRow('world_entries', {
      project_id: projectId, category_id: categoryIds.get(slug)!, name: text(element.name, 200) || 'Untitled',
      description: text(element.description, 100000), attributes: element.details ?? {},
    });
    ids.set(element.id, row.id);
  }
  for (const element of book.worldElements ?? []) {
    for (const related of element.relatedElements ?? []) {
      const source = ids.get(element.id);
      const target = ids.get(related);
      if (source && target && source !== target) await insertRow('world_entry_links', { project_id: projectId, source_entry_id: source, target_entry_id: target }).catch(() => undefined);
    }
  }

  const statuses: Record<string, string> = { draft: 'drafting', outline: 'outlined', written: 'written', revised: 'revised' };
  for (const scene of book.scenes ?? []) {
    const notes = [scene.notes, scene.location ? `Location: ${scene.location}` : ''].filter(Boolean).join('\n');
    const row = await insertRow('scenes', {
      project_id: projectId, title: text(scene.title, 300) || 'Untitled scene', summary: text(scene.description, 10000), content_notes: text(notes, 20000),
      chapter_id: chapterByNumber.get(scene.chapter ?? 0) ?? null, status: statuses[scene.status ?? ''] ?? 'idea', sort_order: scene.order ?? 0,
    });
    ids.set(scene.id, row.id);
    for (const characterId of scene.characters ?? []) {
      const mapped = ids.get(characterId);
      if (mapped) await insertRow('scene_characters', { project_id: projectId, scene_id: row.id, character_id: mapped });
    }
  }

  for (const [index, point] of (book.plotPoints ?? []).entries()) {
    const row = await insertRow('plot_points', { project_id: projectId, title: text(point.title, 300) || 'Plot point', description: text(point.description, 10000), type: text(point.type, 60) || 'beat', sequence: index + 1 });
    for (const sceneId of point.scenes ?? []) {
      const mapped = ids.get(sceneId);
      if (mapped) await insertRow('plot_point_scenes', { project_id: projectId, plot_point_id: row.id, scene_id: mapped });
    }
  }

  for (const map of book.maps ?? []) {
    await insertRow('maps', { project_id: projectId, title: text(map.name, 200) || 'Imported map', document: convertLegacyMap(map.canvasJson) as never });
  }
}

/** Imports one book at a time; a failure leaves that book's original data ready to retry. */
export async function importLegacyBooks(): Promise<{ imported: number; failed: string[] }> {
  const failed: string[] = [];
  let imported = 0;
  for (const book of readLegacyBooks()) {
    try {
      await importBook(book);
      const done = JSON.parse(localStorage.getItem(DONE_KEY) ?? '[]') as string[];
      localStorage.setItem(DONE_KEY, JSON.stringify([...done, book.id]));
      imported += 1;
    } catch {
      failed.push(book.title || 'Untitled');
    }
  }
  return { imported, failed };
}
