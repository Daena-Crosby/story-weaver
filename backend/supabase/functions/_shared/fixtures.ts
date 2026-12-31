// Deterministic stand-ins used only when AI_PROVIDER=fixture (tests and the local development stack).
// Responses are labelled "development-fixture" in provenance and are never presented as model output.
import type { AiFeature } from './aiSchemas.ts';

export const FIXTURE_REPLIES: Record<Exclude<AiFeature, 'map_image'>, unknown> = {
  worldbuilding: { suggestions: [{ title: 'The Tide Ledger', category: 'Customs', summary: 'Households record every high water in a shared ledger.', details: 'Disputes about land are settled by reading it aloud.', assumptions: ['The settlement is coastal.'] }] },
  names: { names: [{ name: 'Isolde Marrow', note: 'Soft opening, hard close.' }, { name: 'Tobiah Fenwick', note: 'Old county register style.' }] },
  character: { prompts: [{ area: 'contradiction', question: 'What do they keep that they claim to despise?', suggestion: 'A letter they say they burned.' }] },
  plot: { ideas: [{ kind: 'clue', title: 'The wet coat', description: 'Someone claims to have stayed in all evening, but their coat is still damp.' }] },
  map_plan: {
    title: 'The Saltmarsh Reach',
    regions: [{ name: 'Low Fen', terrain: 'marsh', points: [{ x: 0.15, y: 0.2 }, { x: 0.55, y: 0.18 }, { x: 0.6, y: 0.62 }, { x: 0.2, y: 0.7 }] }],
    waterways: [{ name: 'The Sallow', points: [{ x: 0.05, y: 0.4 }, { x: 0.4, y: 0.45 }, { x: 0.95, y: 0.7 }] }],
    routes: [{ name: 'Causeway', points: [{ x: 0.3, y: 0.35 }, { x: 0.7, y: 0.5 }] }],
    settlements: [{ name: 'Harrowgate Quay', kind: 'port', x: 0.3, y: 0.35 }, { name: 'Wick', kind: 'village', x: 0.7, y: 0.5 }],
    landmarks: [{ name: 'The Drowned Bell', x: 0.5, y: 0.55 }],
  },
};

/** A 1×1 parchment-coloured PNG. */
export const FIXTURE_IMAGE = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mN89+rJfwAJrQPcDBEkbAAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
