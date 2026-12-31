import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { History, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import { Modal } from '../../components/ui';
import { useAutosaveRecord } from '../../components/ui/hooks';
import { useConfirm } from '../../components/ui/confirm';
import { SaveStatus } from '../../components/ui';
import { docToText, type Doc } from '../../lib/doc';
import { formatAgo, formatNumber } from '../../lib/format';
import { supabase } from '../../services/supabase';
import { friendlyError, unwrap } from '../../services/errors';
import { updateRow, useRows } from '../../services/rows';
import { useCurrentProject } from '../../app/projectContext';
import { chapterSaver, patchChapterCache, type Chapter } from './chapterSavers';
import { useUser } from '../auth/AuthProvider';

const KINDS: Record<string, string> = { manual: 'Checkpoint', auto: 'Automatic', 'pre-restore': 'Before restore', conflict: 'Conflict copy' };

function Versions({ chapter, onReplaced }: { chapter: Chapter; onReplaced: () => void }) {
  const user = useUser();
  const client = useQueryClient();
  const confirm = useConfirm();
  const [label, setLabel] = useState('');
  const [viewing, setViewing] = useState<string>();
  const versions = useQuery({
    queryKey: ['versions', chapter.id],
    queryFn: async () => unwrap(await supabase.from('chapter_versions').select('id, label, kind, word_count, created_at, version_number').eq('chapter_id', chapter.id).order('version_number', { ascending: false }).limit(60)),
  });
  const preview = useQuery({
    queryKey: ['version', viewing], enabled: Boolean(viewing),
    queryFn: async () => unwrap(await supabase.from('chapter_versions').select('content_doc').eq('id', viewing!).single()).content_doc as unknown as Doc,
  });

  const checkpoint = async () => {
    try {
      const saver = chapterSaver(client, user.id, chapter);
      await saver.flush();
      if (saver.hasUnsavedChanges) { toast.error('Save the chapter first; it could not reach the server.'); return; }
      unwrap(await supabase.rpc('create_chapter_version', { p_chapter_id: chapter.id, p_label: label.trim() }));
      setLabel('');
      await versions.refetch();
      toast.success('Checkpoint saved.');
    } catch (error) {
      toast.error(friendlyError(error).message);
    }
  };

  const restore = async (id: string) => {
    if (!(await confirm({ title: 'Restore this version?', message: 'The current text is kept as a version first, so you can return to it.', confirmLabel: 'Restore' }))) return;
    try {
      const saver = chapterSaver(client, user.id, chapter);
      await saver.flush();
      if (saver.hasUnsavedChanges) { toast.error('Save the chapter first; it could not reach the server.'); return; }
      const result = unwrap(await supabase.rpc('restore_chapter_version', { p_version_id: id, p_expected_revision: saver.revision })) as unknown as { status: string; revision: number; word_count: number; content_doc?: Doc };
      if (result.status === 'conflict') { toast.error('This chapter changed elsewhere. Reload it before restoring.'); return; }
      const restored = unwrap(await supabase.from('chapters').select('content_doc, content_text, word_count, revision, last_modified_at').eq('id', chapter.id).single());
      saver.revision = restored.revision;
      patchChapterCache(client, chapter.project_id, chapter.id, restored as unknown as Partial<Chapter>);
      setViewing(undefined);
      onReplaced();
      await versions.refetch();
      toast.success('Version restored.');
    } catch (error) {
      toast.error(friendlyError(error).message);
    }
  };

  return (
    <section aria-labelledby="versions-heading">
      <h3 id="versions-heading" className="mb-2 flex items-center gap-2 text-lg"><History size={14} />Version history</h3>
      <form className="flex gap-1" onSubmit={(e) => { e.preventDefault(); void checkpoint(); }}>
        <input className="field !min-h-8 text-xs" placeholder="Checkpoint name (optional)" aria-label="Checkpoint name" value={label} maxLength={200} onChange={(e) => setLabel(e.target.value)} />
        <button type="submit" className="btn btn-sm">Save</button>
      </form>
      <ul className="m-0 mt-2 list-none p-0">
        {versions.data?.map((version) => (
          <li key={version.id}>
            <button type="button" className="index-row flex-col !items-start !gap-0" onClick={() => setViewing(version.id)}>
              <span className="text-[13px]">{version.label || KINDS[version.kind]}</span>
              <span className="meta text-[9.5px]">{formatAgo(version.created_at)} · {formatNumber(version.word_count)} words</span>
            </button>
          </li>
        ))}
      </ul>
      {versions.data?.length === 0 ? <p className="mt-2 text-xs text-muted">Snapshots appear here as you write. The latest 50 automatic ones are kept, plus every checkpoint you save.</p> : null}
      <Modal open={Boolean(viewing)} onOpenChange={(open) => { if (!open) setViewing(undefined); }} title="Earlier version" wide>
        <pre className="paper m-0 max-h-[50vh] overflow-auto whitespace-pre-wrap p-4 font-reading text-sm">{preview.data ? docToText(preview.data) : 'Opening…'}</pre>
        <div className="mt-3 flex justify-end"><button type="button" className="btn btn-primary" onClick={() => void restore(viewing!)}><RotateCcw size={13} />Restore this version</button></div>
      </Modal>
    </section>
  );
}

/** Chapter metadata, linked scenes and history. Hidden by default so it never narrows the page. */
export function Inspector({ chapter, onReplaced }: { chapter: Chapter; onReplaced: () => void }) {
  const project = useCurrentProject();
  const client = useQueryClient();
  const scenes = useRows('scenes', project.id);
  const sceneCharacters = useRows('scene_characters', project.id);
  const characters = useRows('characters', project.id);
  const form = useAutosaveRecord({ notes: chapter.notes, status: chapter.status, goal_words: chapter.goal_words }, async (patch) => {
    const updated = await updateRow('chapters', chapter.id, patch);
    patchChapterCache(client, project.id, chapter.id, { notes: updated.notes, status: updated.status, goal_words: updated.goal_words });
  });

  const linked = (scenes.data ?? []).filter((s) => s.chapter_id === chapter.id);
  const sceneIds = new Set(linked.map((s) => s.id));
  const present = new Set([...(sceneCharacters.data ?? []).filter((l) => sceneIds.has(l.scene_id)).map((l) => l.character_id), ...linked.map((s) => s.pov_character_id)]);
  const cast = (characters.data ?? []).filter((c) => present.has(c.id));

  return (
    <div className="space-y-6 p-4">
      <section className="space-y-3">
        <div className="flex items-center justify-between"><h3 className="text-lg">Chapter</h3><SaveStatus phase={form.state.phase} savedAt={form.state.savedAt} onRetry={form.retry} /></div>
        <label className="block"><span className="label">Status</span><select className="field" value={form.values.status} onChange={(e) => form.update({ status: e.target.value })}><option value="draft">Draft</option><option value="revision">In revision</option><option value="final">Final</option></select></label>
        <label className="block"><span className="label">Word goal</span><input className="field" type="number" min={0} max={1000000} value={form.values.goal_words ?? ''} onChange={(e) => form.update({ goal_words: e.target.value === '' ? null : Math.max(0, Math.round(Number(e.target.value))) })} /></label>
        <label className="block"><span className="label">Notes</span><textarea className="field" rows={5} maxLength={20000} value={form.values.notes} onChange={(e) => form.update({ notes: e.target.value })} /></label>
      </section>
      <section>
        <h3 className="mb-2 text-lg">Scenes</h3>
        {linked.length ? <ul className="m-0 list-none p-0">{linked.map((scene) => <li key={scene.id}><Link className="block border-b border-line py-1.5 text-[13px] no-underline hover:text-accent" to={`/projects/${project.id}/plot?scene=${scene.id}`}>{scene.title}</Link></li>)}</ul>
          : <p className="text-xs text-muted">No scenes are assigned to this chapter. <Link className="underline" to={`/projects/${project.id}/plot`}>Plan one</Link></p>}
      </section>
      <section>
        <h3 className="mb-2 text-lg">Characters present</h3>
        {cast.length ? <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">{cast.map((c) => <li key={c.id}><Link className="btn btn-sm" to={`/projects/${project.id}/characters?select=${c.id}`}>{c.name}</Link></li>)}</ul>
          : <p className="text-xs text-muted">Drawn from the chapter’s scenes.</p>}
      </section>
      <Versions chapter={chapter} onReplaced={onReplaced} />
    </div>
  );
}
