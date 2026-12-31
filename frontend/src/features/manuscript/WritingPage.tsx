import { useCallback, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { useCurrentProject } from '../../app/projectContext';
import { EmptyState, ErrorState, Loading, Modal } from '../../components/ui';
import { useConfirm } from '../../components/ui/confirm';
import { useMediaQuery } from '../../components/ui/hooks';
import { deleteRows, insertRow, reorder, rowsKey, updateRow, useProjectMutation, useRows } from '../../services/rows';
import { projectKey, updateProject } from '../../services/projects';
import { deleteDraft, draftKey } from '../../lib/drafts';
import { useUser } from '../auth/AuthProvider';
import { chapterSaver, discardChapterSaver, patchChapterCache, type Chapter } from './chapterSavers';
import { ChapterEditor } from './ChapterEditor';
import { ChapterNavigator } from './ChapterNavigator';
import { Inspector } from './Inspector';
import { ExportDialog } from './ExportDialog';
import { ImportDialog } from './ImportDialog';

export function WritingPage() {
  const project = useCurrentProject();
  const user = useUser();
  const client = useQueryClient();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const { chapterId } = useParams();
  const query = useRows('chapters', project.id);
  const chapters = (query.data ?? []) as unknown as Chapter[];
  const wide = useMediaQuery('(min-width: 1024px)');
  const roomy = useMediaQuery('(min-width: 1440px)');
  const [focus, setFocus] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [inspector, setInspector] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [renaming, setRenaming] = useState<Chapter>();
  const [generation, setGeneration] = useState(0);
  const onReplaced = useCallback(() => setGeneration((g) => g + 1), []);

  const active = chapters.find((c) => c.id === chapterId) ?? (chapterId ? undefined : chapters.find((c) => c.id === project.last_chapter_id) ?? chapters[0]);
  const base = `/projects/${project.id}/write`;
  const select = (id: string) => { setDrawer(false); navigate(`${base}/${id}`); };

  useEffect(() => {
    if (!active || project.last_chapter_id === active.id) return;
    void updateProject(project.id, { last_chapter_id: active.id }).then((updated) => client.setQueryData(projectKey(project.id), updated)).catch(() => undefined);
  }, [active, project.id, project.last_chapter_id, client]);

  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'f') { event.preventDefault(); setFocus((v) => !v); }
      if (event.key === 'Escape' && !document.querySelector('[role="dialog"], [role="search"][aria-label="Find and replace"]')) setFocus(false);
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  }, []);

  const create = useProjectMutation(project.id, async () => insertRow('chapters', { project_id: project.id, title: '' }));
  const createChapter = () => create.mutate(undefined, { onSuccess: (row) => select(row.id) });

  const reorderChapters = useProjectMutation(project.id, async (ids: string[]) => {
    client.setQueryData<Chapter[]>(rowsKey('chapters', project.id), ids.map((id, i) => ({ ...chapters.find((c) => c.id === id)!, number: i + 1, sort_order: i + 1 })));
    await reorder('chapters', project.id, ids);
  });

  const rename = useProjectMutation(project.id, async ({ id, title }: { id: string; title: string }) => {
    const updated = await updateRow('chapters', id, { title: title.slice(0, 300) });
    patchChapterCache(client, project.id, id, { title: updated.title });
  });

  const duplicate = useProjectMutation(project.id, async (source: Chapter) => {
    const saver = chapterSaver(client, user.id, source);
    await saver.flush();
    const doc = saver.pending ?? (client.getQueryData<Chapter[]>(rowsKey('chapters', project.id))?.find((c) => c.id === source.id) ?? source).content_doc;
    const copy = await insertRow('chapters', {
      project_id: project.id, title: `${source.title || `Chapter ${source.number}`} (copy)`.slice(0, 300), content_doc: doc as never,
      status: source.status, notes: source.notes, goal_words: source.goal_words,
    });
    const ids = chapters.map((c) => c.id);
    ids.splice(ids.indexOf(source.id) + 1, 0, copy.id);
    await reorder('chapters', project.id, ids);
    return copy;
  }, 'Chapter duplicated.');

  const remove = useProjectMutation(project.id, async (chapter: Chapter) => {
    discardChapterSaver(chapter.id);
    await deleteRows('chapters', { id: chapter.id });
    await deleteDraft(draftKey(user.id, chapter.id)).catch(() => undefined);
    const rest = chapters.filter((c) => c.id !== chapter.id).map((c) => c.id);
    if (rest.length) await reorder('chapters', project.id, rest);
  }, 'Chapter deleted.');

  const requestDelete = async (chapter: Chapter) => {
    const ok = await confirm({
      title: `Delete chapter ${chapter.number}?`,
      message: `“${chapter.title || 'Untitled chapter'}” (${chapter.word_count} words) and its version history are removed. Its scenes remain, unassigned. This cannot be undone.`,
      danger: true, confirmLabel: 'Delete chapter',
    });
    if (!ok) return;
    const index = chapters.findIndex((c) => c.id === chapter.id);
    const neighbour = chapters[index + 1] ?? chapters[index - 1];
    remove.mutate(chapter, { onSuccess: () => { if (active?.id === chapter.id) navigate(neighbour ? `${base}/${neighbour.id}` : base, { replace: true }); } });
  };

  if (query.isPending) return <Loading label="Opening the manuscript" />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  const navigator = (
    <ChapterNavigator chapters={chapters} activeId={active?.id} onSelect={select} onCreate={createChapter} onImport={() => setImporting(true)}
      onReorder={(ids) => reorderChapters.mutate(ids)} onRename={setRenaming} onDuplicate={(c) => duplicate.mutate(c, { onSuccess: (copy) => select(copy.id) })} onDelete={(c) => void requestDelete(c)} />
  );
  const showInspector = inspector && !focus && active;

  return (
    <div className={focus ? 'fixed inset-0 z-40 flex bg-bg' : `flex h-[calc(100dvh-3.5rem)] ${showInspector && roomy ? '' : ''}`}>
      <h1 className="sr-only">Manuscript of {project.title}</h1>
      {wide && !focus ? <aside aria-label="Chapter navigator" className="w-[272px] shrink-0 border-r border-line bg-surface">{navigator}</aside> : null}
      <div className="flex min-w-0 flex-1 flex-col">
        {active ? (
          <ChapterEditor key={`${active.id}:${generation}`} chapter={active} onReplaced={onReplaced} chrome={{
            focus, inspectorOpen: inspector,
            onToggleFocus: () => setFocus((v) => !v),
            onOpenNavigator: () => setDrawer(true),
            onToggleInspector: () => setInspector((v) => !v),
            onExport: () => setExporting(true),
            onTitle: (title) => rename.mutate({ id: active.id, title }),
          }} />
        ) : (
          <div className="grid flex-1 place-items-center p-6">
            <EmptyState title={chapters.length ? 'That chapter is not here' : 'The first page is blank'}
              action={<>
                <button type="button" className="btn btn-primary" onClick={chapters.length ? () => select(chapters[0]!.id) : createChapter} disabled={create.isPending}>{chapters.length ? 'Open the first chapter' : 'Start chapter one'}</button>
                <button type="button" className="btn" onClick={() => setImporting(true)}>Import a draft</button>
              </>}>
              {chapters.length ? 'It may have been deleted.' : 'Your words are saved automatically as you write.'}
            </EmptyState>
          </div>
        )}
      </div>
      {showInspector && roomy ? <aside aria-label="Chapter inspector" className="w-[300px] shrink-0 overflow-y-auto border-l border-line bg-surface"><Inspector key={active.id} chapter={active} onReplaced={onReplaced} /></aside> : null}

      <Modal open={Boolean(showInspector && !roomy)} onOpenChange={setInspector} title="Chapter notes">{active ? <Inspector key={active.id} chapter={active} onReplaced={onReplaced} /> : null}</Modal>
      <Modal open={drawer && !wide} onOpenChange={setDrawer} title="Chapters"><div className="h-[60vh]">{navigator}</div></Modal>
      <Modal open={Boolean(renaming)} onOpenChange={(open) => { if (!open) setRenaming(undefined); }} title="Rename chapter">
        <form className="space-y-3" onSubmit={(e) => {
          e.preventDefault();
          const title = String(new FormData(e.currentTarget).get('title') ?? '').trim();
          rename.mutate({ id: renaming!.id, title }, { onSuccess: () => toast.success('Chapter renamed.') });
          setRenaming(undefined);
        }}>
          <input autoFocus name="title" className="field" aria-label="New chapter title" defaultValue={renaming?.title} maxLength={300} />
          <button type="submit" className="btn btn-primary">Rename</button>
        </form>
      </Modal>
      <ExportDialog open={exporting} onOpenChange={setExporting} />
      <ImportDialog projectId={project.id} open={importing} onOpenChange={setImporting} onImported={select} />
    </div>
  );
}
