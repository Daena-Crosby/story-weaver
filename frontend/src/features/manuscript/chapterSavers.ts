// One autosaver per chapter, kept outside React so a save in progress survives navigation.
import type { QueryClient } from '@tanstack/react-query';
import { Autosaver, type SaveOutcome } from '../../lib/autosave';
import type { Doc } from '../../lib/doc';
import { deleteDraft, draftKey, writeDraft } from '../../lib/drafts';
import { countWords } from '../../lib/wordCount';
import { docToText } from '../../lib/doc';
import { supabase } from '../../services/supabase';
import { friendlyError, unwrap } from '../../services/errors';
import { rowsKey } from '../../services/rows';
import type { Tables } from '../../types/database';

export type Chapter = Omit<Tables<'chapters'>, 'content_doc'> & { content_doc: Doc };
type Result = { status: 'saved' | 'conflict'; revision: number; word_count: number; saved_at: string; content_doc?: Doc };

const savers = new Map<string, Autosaver<Doc>>();

export function patchChapterCache(client: QueryClient, projectId: string, chapterId: string, patch: Partial<Chapter>) {
  client.setQueryData<Chapter[]>(rowsKey('chapters', projectId), (rows) => rows?.map((row) => row.id === chapterId ? { ...row, ...patch } : row));
}

export function chapterSaver(client: QueryClient, userId: string, chapter: Chapter): Autosaver<Doc> {
  const existing = savers.get(chapter.id);
  if (existing) return existing;
  const key = draftKey(userId, chapter.id);

  const saver: Autosaver<Doc> = new Autosaver<Doc>({
    revision: chapter.revision,
    save: async (doc, revision): Promise<SaveOutcome<Doc>> => {
      const response = await supabase.rpc('save_chapter', { p_chapter_id: chapter.id, p_expected_revision: revision, p_content_doc: doc as never })
        .then((r) => r, (error: unknown) => ({ data: null, error }));
      if (response.error) throw friendlyError(response.error);
      const result = response.data as unknown as Result;
      if (result.status === 'conflict') return { status: 'conflict', revision: result.revision, remote: result.content_doc!, savedAt: result.saved_at };
      // Updated before the cache so the editor never mistakes its own save for a remote change.
      saver.revision = result.revision;
      patchChapterCache(client, chapter.project_id, chapter.id, {
        content_doc: doc, revision: result.revision, word_count: result.word_count, content_text: docToText(doc), last_modified_at: result.saved_at,
      });
      void client.invalidateQueries({ queryKey: ['session', chapter.id] });
      void client.invalidateQueries({ queryKey: ['summaries'] });
      return { status: 'saved', revision: result.revision, savedAt: result.saved_at };
    },
    onDraft: (doc, revision) => {
      const work = doc ? writeDraft({ key, doc, revision, updatedAt: new Date().toISOString() }) : deleteDraft(key);
      void work.catch(() => undefined);
    },
  });
  savers.set(chapter.id, saver);
  return saver;
}

export function discardChapterSaver(chapterId: string) {
  savers.get(chapterId)?.dispose();
  savers.delete(chapterId);
}

export const flushAllChapters = () => Promise.all([...savers.values()].map((saver) => saver.flush()));

export function clearChapterSavers() {
  savers.forEach((saver) => saver.dispose());
  savers.clear();
}

/** Server-confirmed snapshot of the author's text, used before anything would replace it. */
export async function preserveAsVersion(chapter: Chapter, doc: Doc, label: string) {
  unwrap(await supabase.from('chapter_versions').insert({ project_id: chapter.project_id, chapter_id: chapter.id, content_doc: doc as never, label, kind: 'conflict' }));
}

export const liveWordCount = (doc: Doc) => countWords(docToText(doc));

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', (event) => {
    if ([...savers.values()].some((saver) => saver.hasUnsavedChanges)) event.preventDefault();
  });
  window.addEventListener('online', () => savers.forEach((saver) => { if (saver.hasUnsavedChanges) saver.retry(); }));
}
