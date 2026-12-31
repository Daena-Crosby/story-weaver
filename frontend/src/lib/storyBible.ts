// Turns a project's planning and worldbuilding records into readable, organised documents.
import type { JSONContent } from '@tiptap/core';
import type { StoryBibleData } from '../services/exportData';
import { CHARACTER_SECTIONS } from './characterProfile';
import type { Doc } from './doc';
import type { ExportDocument, ExportSection } from './export/model';

export const STORY_BIBLE_PARTS = [
  ['summary', 'Project summary'], ['characters', 'Characters'], ['relationships', 'Relationships'],
  ['world', 'World and locations'], ['plot', 'Plot and scenes'], ['maps', 'Maps'],
] as const;
export type StoryBiblePart = (typeof STORY_BIBLE_PARTS)[number][0];

const text = (value: string): JSONContent => ({ type: 'text', text: value });
const heading = (value: string, level = 1): JSONContent => ({ type: 'heading', attrs: { level }, content: [text(value)] });
const paragraphs = (value: unknown): JSONContent[] =>
  String(value ?? '').split(/\n{2,}/).map((block) => block.trim()).filter(Boolean)
    .map((block) => ({ type: 'paragraph', content: block.split('\n').flatMap((line, i) => [...(i ? [{ type: 'hardBreak' }] : []), ...(line ? [text(line)] : [])]) }));
const labelled = (label: string, value: unknown): JSONContent[] => {
  const content = paragraphs(value);
  return content.length ? [heading(label, 3), ...content] : [];
};
const facts = (pairs: [string, unknown][]): JSONContent[] => {
  const shown = pairs.filter(([, value]) => value !== null && value !== undefined && String(value).trim() !== '');
  if (!shown.length) return [];
  return [{ type: 'bulletList', content: shown.map(([label, value]) => ({ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: `${label}: `, marks: [{ type: 'bold' }] }, text(String(value))] }] })) }];
};
const list = (items: string[]): JSONContent[] =>
  items.length ? [{ type: 'bulletList', content: items.map((item) => ({ type: 'listItem', content: [{ type: 'paragraph', content: [text(item)] }] })) }] : [];
const section = (title: string, content: JSONContent[]): ExportSection => ({ title, doc: { type: 'doc', content: content.length ? content : paragraphs('Nothing recorded yet.') } as Doc });

function summary({ project, chapters, characters, entries, scenes }: StoryBibleData) {
  const settings = (project.settings ?? {}) as { customFields?: { label: string; value: string }[] };
  return section('Project summary', [
    ...facts([['Genre', project.genre], ['Status', project.status], ['Target words', project.target_word_count],
      ['Words written', chapters.reduce((sum, c) => sum + c.word_count, 0)], ['Chapters', chapters.length],
      ['Characters', characters.length], ['World entries', entries.length], ['Scenes', scenes.length]]),
    ...labelled('Synopsis', project.synopsis),
    ...facts((settings.customFields ?? []).map((field) => [field.label, field.value])),
  ]);
}

function characterDossiers({ characters, milestones }: StoryBibleData) {
  return section('Characters', characters.flatMap((character) => {
    const profile = (character.profile ?? {}) as Record<string, unknown> & { custom?: { label: string; value: string }[] };
    const arc = milestones.filter((m) => m.character_id === character.id).sort((a, b) => a.sequence - b.sequence);
    return [
      heading(character.name),
      ...facts([['Role', character.role], ['Species', character.species], ['Age', character.age], ['Status', character.status], ['Tags', character.tags.join(', ')]]),
      ...paragraphs(character.summary),
      ...CHARACTER_SECTIONS.flatMap((group) => group.fields.flatMap(([key, label]) => labelled(label, profile[key]))),
      ...(profile.custom ?? []).flatMap((field) => labelled(field.label || 'Detail', field.value)),
      ...(arc.length ? [heading('Arc milestones', 3), ...list(arc.map((m) => m.description ? `${m.title}: ${m.description}` : m.title))] : []),
    ];
  }));
}

function relationships({ characters, relationships: links }: StoryBibleData) {
  const name = new Map(characters.map((c) => [c.id, c.name]));
  return section('Relationships', list(links.map((link) =>
    `${name.get(link.source_character_id)} ${link.directionality === 'mutual' ? '↔' : '→'} ${name.get(link.target_character_id)}: ${link.relationship_type}${link.description ? `. ${link.description}` : ''}`)));
}

function world({ categories, entries, links }: StoryBibleData) {
  const name = new Map(entries.map((entry) => [entry.id, entry.name]));
  return section('World and locations', categories.flatMap((category) => {
    const members = entries.filter((entry) => entry.category_id === category.id);
    if (!members.length) return [];
    return [heading(category.name), ...paragraphs(category.description), ...members.flatMap((entry) => {
      const related = links.filter((l) => l.source_entry_id === entry.id || l.target_entry_id === entry.id)
        .map((l) => `${name.get(l.source_entry_id === entry.id ? l.target_entry_id : l.source_entry_id)} (${l.relationship_type})${l.notes ? `: ${l.notes}` : ''}`);
      return [
        heading(entry.name, 2),
        ...facts([...Object.entries((entry.attributes ?? {}) as Record<string, unknown>), ['Status', entry.status], ['Tags', entry.tags.join(', ')]]),
        ...paragraphs(entry.summary), ...paragraphs(entry.description),
        ...(related.length ? [heading('Connected to', 3), ...list(related)] : []),
        ...labelled('Research notes', entry.research_notes), ...labelled('Sources', entry.citations),
      ];
    })];
  }));
}

function plot({ chapters, characters, entries, scenes, sceneCharacters, plotPoints }: StoryBibleData) {
  const character = new Map(characters.map((c) => [c.id, c.name]));
  const place = new Map(entries.map((e) => [e.id, e.name]));
  const chapter = new Map(chapters.map((c) => [c.id, c.title || `Chapter ${c.number}`]));
  const beats = [...plotPoints].sort((a, b) => a.sequence - b.sequence);
  return section('Plot and scenes', [
    ...(beats.length ? [heading('Plot beats'), ...list(beats.map((p) => `${p.act ? `Act ${p.act}. ` : ''}${p.title}${p.description ? `: ${p.description}` : ''}`))] : []),
    ...scenes.flatMap((scene) => {
      const threads = (Array.isArray(scene.threads) ? scene.threads : []) as { kind: string; text: string; resolved: boolean }[];
      return [
        heading(scene.title),
        ...facts([['Status', scene.status], ['Act', scene.act], ['Chapter', scene.chapter_id ? chapter.get(scene.chapter_id) : null],
          ['Point of view', scene.pov_character_id ? character.get(scene.pov_character_id) : null],
          ['Location', scene.location_entry_id ? place.get(scene.location_entry_id) : null], ['In-world time', scene.in_world_time],
          ['Characters', sceneCharacters.filter((link) => link.scene_id === scene.id).map((link) => character.get(link.character_id)).join(', ')]]),
        ...labelled('What happens', scene.summary), ...labelled('Purpose', scene.purpose), ...labelled('Conflict', scene.conflict),
        ...labelled('Outcome', scene.outcome), ...labelled('Notes', scene.content_notes),
        ...(threads.length ? [heading('Threads', 3), ...list(threads.map((t) => `${t.kind}: ${t.text} (${t.resolved ? 'resolved' : 'open'})`))] : []),
      ];
    }),
  ]);
}

function maps({ maps: all }: StoryBibleData) {
  return section('Maps', all.flatMap((map) => {
    const elements = ((map.document ?? {}) as { elements?: { name?: string; text?: string; type: string }[] }).elements ?? [];
    const places = [...new Set(elements.filter((e) => e.type === 'point' || e.type === 'label' || e.type === 'polygon').map((e) => (e.text || e.name || '').trim()).filter(Boolean))];
    return [heading(map.title), ...paragraphs(map.description), ...list(places)];
  }));
}

const BUILDERS: Record<StoryBiblePart, (data: StoryBibleData) => ExportSection> = {
  summary, characters: characterDossiers, relationships, world, plot, maps,
};

export function buildStoryBible(data: StoryBibleData, parts: StoryBiblePart[], author?: string): ExportDocument {
  return {
    title: `${data.project.title}: story bible`,
    author,
    sections: STORY_BIBLE_PARTS.filter(([part]) => parts.includes(part)).map(([part]) => BUILDERS[part](data)),
  };
}
