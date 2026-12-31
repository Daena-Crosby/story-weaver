import type { Json } from '../../types/database';

export type Thread = { id: string; kind: 'clue' | 'reveal' | 'foreshadowing' | 'thread'; text: string; resolved: boolean };

export const threadsOf = (value: Json): Thread[] => Array.isArray(value) ? value as unknown as Thread[] : [];
export const hasOpenThread = (value: Json) => threadsOf(value).some((t) => !t.resolved);
