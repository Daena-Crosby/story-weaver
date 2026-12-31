import { describe, expect, it } from 'vitest';
import { toMarkdown } from '../../src/lib/export/markdown';
import type { StoryBibleData } from '../../src/services/exportData';
import { buildStoryBible } from '../../src/lib/storyBible';

const data = {
  project: { title: 'Tide', genre: 'Mystery', status: 'drafting', target_word_count: 80000, synopsis: 'A ledger goes missing.', settings: {} },
  chapters: [{ id: 'c1', number: 1, title: 'Low water', word_count: 12 }],
  characters: [
    { id: 'a', name: 'Mallory', role: 'protagonist', species: null, age: 41, status: '', summary: 'Keeps the ledger.', tags: [], profile: { fear: 'The sea', custom: [{ label: 'Tell', value: 'Counts twice' }] } },
    { id: 'b', name: 'Wick', role: 'supporting', species: null, age: null, status: '', summary: '', tags: [], profile: {} },
  ],
  relationships: [{ source_character_id: 'a', target_character_id: 'b', directionality: 'directed', relationship_type: 'suspects', description: '' }],
  milestones: [{ character_id: 'a', sequence: 1, title: 'Confesses', description: '' }],
  categories: [{ id: 'g', name: 'Geography', description: '' }, { id: 'h', name: 'History', description: '' }],
  entries: [{ id: 'e', category_id: 'g', name: 'The Causeway', summary: 'Floods twice a day.', description: '', attributes: { Length: '2 miles' }, tags: ['coast'], status: '', research_notes: '', citations: '' }],
  links: [],
  scenes: [{ id: 's', title: 'Crossing', status: 'idea', act: 1, chapter_id: 'c1', pov_character_id: 'a', location_entry_id: 'e', in_world_time: null, summary: 'Night.', purpose: '', conflict: '', outcome: '', content_notes: '', threads: [{ kind: 'clue', text: 'Wet boots', resolved: false }] }],
  sceneCharacters: [{ scene_id: 's', character_id: 'b' }],
  plotPoints: [],
  maps: [],
} as unknown as StoryBibleData;

describe('story bible', () => {
  it('writes organised, readable sections with names rather than identifiers', () => {
    const markdown = toMarkdown(buildStoryBible(data, ['summary', 'characters', 'relationships', 'world', 'plot']));
    for (const expected of ['# Project summary', 'A ledger goes missing.', '## Mallory', '**Age:** 41', 'What they fear', 'Counts twice', 'Confesses',
      'Mallory → Wick: suspects', '## Geography', '### The Causeway', '**Length:** 2 miles', '**Point of view:** Mallory', '**Location:** The Causeway',
      '**Characters:** Wick', 'clue: Wet boots (open)']) {
      expect(markdown).toContain(expected);
    }
    expect(markdown).not.toContain('History');
    expect(markdown).not.toContain('Species');
  });

  it('includes only the chosen parts', () => {
    const document = buildStoryBible(data, ['world'], 'Ada');
    expect(document.sections.map((s) => s.title)).toEqual(['World and locations']);
    expect(document.author).toBe('Ada');
  });
});
