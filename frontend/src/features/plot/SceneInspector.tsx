import { useState } from 'react';
import { Plus, Sparkles, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { SaveStatus } from '../../components/ui';
import { useAutosaveRecord } from '../../components/ui/hooks';
import { useConfirm } from '../../components/ui/confirm';
import { useCurrentProject } from '../../app/projectContext';
import { deleteRows, insertRow, useProjectMutation, useRows, useSaveRow } from '../../services/rows';
import { projectSettings } from '../../services/projects';
import type { Tables } from '../../types/database';
import { AiDialog, CopyButton, Suggestion, useAiEnabled, type ContextOption } from '../ai/AiDialog';
import { DEFAULT_SCENE_STATUSES } from '../settings/constants';
import { threadsOf, type Thread } from './threads';

type Scene = Tables<'scenes'>;

export function SceneInspector({ scene, onDeleted }: { scene: Scene; onDeleted: () => void }) {
  const project = useCurrentProject();
  const confirm = useConfirm();
  const aiEnabled = useAiEnabled();
  const chapters = useRows('chapters', project.id);
  const characters = useRows('characters', project.id);
  const entries = useRows('world_entries', project.id);
  const cast = useRows('scene_characters', project.id);
  const points = useRows('plot_points', project.id);
  const pointLinks = useRows('plot_point_scenes', project.id);
  const [asking, setAsking] = useState(false);
  const statuses = projectSettings(project).sceneStatuses ?? DEFAULT_SCENE_STATUSES;

  const save = useSaveRow('scenes', project.id, scene.id);
  const form = useAutosaveRecord({
    title: scene.title, summary: scene.summary, purpose: scene.purpose, conflict: scene.conflict, outcome: scene.outcome, content_notes: scene.content_notes,
    status: scene.status, act: scene.act, chapter_id: scene.chapter_id, pov_character_id: scene.pov_character_id, location_entry_id: scene.location_entry_id,
    in_world_time: scene.in_world_time, threads: scene.threads,
  }, async (patch) => {
    if (patch.title !== undefined && !patch.title.trim()) delete patch.title;
    await save(patch);
  });
  const v = form.values;
  const threads = threadsOf(v.threads);
  const setThreads = (next: Thread[]) => form.update({ threads: next as unknown as Scene['threads'] });

  const inScene = new Set((cast.data ?? []).filter((l) => l.scene_id === scene.id).map((l) => l.character_id));
  const linked = new Set((pointLinks.data ?? []).filter((l) => l.scene_id === scene.id).map((l) => l.plot_point_id));

  const toggleCharacter = useProjectMutation(project.id, async ({ id, on }: { id: string; on: boolean }) => {
    if (on) await insertRow('scene_characters', { project_id: project.id, scene_id: scene.id, character_id: id });
    else await deleteRows('scene_characters', { scene_id: scene.id, character_id: id });
  });
  const togglePoint = useProjectMutation(project.id, async ({ id, on }: { id: string; on: boolean }) => {
    if (on) await insertRow('plot_point_scenes', { project_id: project.id, scene_id: scene.id, plot_point_id: id });
    else await deleteRows('plot_point_scenes', { scene_id: scene.id, plot_point_id: id });
  });
  const remove = useProjectMutation(project.id, () => deleteRows('scenes', { id: scene.id }), 'Scene deleted.');

  const options: ContextOption[] = [
    { type: 'scene', id: scene.id, name: v.title },
    ...(characters.data ?? []).filter((c) => inScene.has(c.id)).map((c) => ({ type: 'character' as const, id: c.id, name: c.name })),
    ...(points.data ?? []).map((p) => ({ type: 'plot_point' as const, id: p.id, name: p.title })),
  ];

  const area = (key: 'summary' | 'purpose' | 'conflict' | 'outcome' | 'content_notes', label: string, max: number) => (
    <label className="block"><span className="label">{label}</span><textarea className="field !min-h-16" rows={2} maxLength={max} value={v[key]} onChange={(e) => form.update({ [key]: e.target.value })} /></label>
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between"><p className="eyebrow">Scene</p><SaveStatus phase={form.state.phase} savedAt={form.state.savedAt} onRetry={form.retry} /></div>
      <input aria-label="Scene title" className="field font-display !text-2xl" value={v.title} maxLength={300} onChange={(e) => form.update({ title: e.target.value })} />
      <div className="grid grid-cols-2 gap-3">
        <label><span className="label">Status</span><select className="field capitalize" value={v.status} onChange={(e) => form.update({ status: e.target.value })}>{[...new Set([v.status, ...statuses])].map((s) => <option key={s}>{s}</option>)}</select></label>
        <label><span className="label">Act</span><input className="field" type="number" min={1} max={20} value={v.act ?? ''} onChange={(e) => form.update({ act: e.target.value === '' ? null : Math.min(20, Math.max(1, Math.round(Number(e.target.value)))) })} /></label>
        <label><span className="label">Chapter</span><select className="field" value={v.chapter_id ?? ''} onChange={(e) => form.update({ chapter_id: e.target.value || null })}><option value="">Unassigned</option>{chapters.data?.map((c) => <option key={c.id} value={c.id}>{c.number}. {c.title || 'Untitled'}</option>)}</select></label>
        <label><span className="label">Point of view</span><select className="field" value={v.pov_character_id ?? ''} onChange={(e) => form.update({ pov_character_id: e.target.value || null })}><option value="">Not set</option>{characters.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label><span className="label">Location</span><select className="field" value={v.location_entry_id ?? ''} onChange={(e) => form.update({ location_entry_id: e.target.value || null })}><option value="">Not set</option>{entries.data?.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label>
        <label><span className="label">Time in the story</span><input className="field" placeholder="e.g. third night of the thaw" value={v.in_world_time ?? ''} maxLength={200} onChange={(e) => form.update({ in_world_time: e.target.value || null })} /></label>
      </div>

      <fieldset className="m-0 border-0 p-0">
        <legend className="label">Characters in the scene</legend>
        <div className="flex flex-wrap gap-1.5">
          {characters.data?.map((c) => <button key={c.id} type="button" className="btn btn-sm" aria-pressed={inScene.has(c.id)} onClick={() => toggleCharacter.mutate({ id: c.id, on: !inScene.has(c.id) })}>{c.name}</button>)}
          {characters.data?.length === 0 ? <p className="hint">No characters yet.</p> : null}
        </div>
      </fieldset>

      {area('summary', 'What happens', 10000)}
      {area('purpose', 'Purpose', 5000)}
      {area('conflict', 'Conflict', 5000)}
      {area('outcome', 'Outcome', 5000)}
      {area('content_notes', 'Notes', 20000)}

      <fieldset className="m-0 border-0 p-0">
        <legend className="label">Plot beats</legend>
        {points.data?.length ? points.data.map((p) => (
          <label key={p.id} className="flex items-center gap-2 py-0.5 text-sm"><input type="checkbox" checked={linked.has(p.id)} onChange={(e) => togglePoint.mutate({ id: p.id, on: e.target.checked })} />{p.title}</label>
        )) : <p className="hint">Add beats in the outline view.</p>}
      </fieldset>

      <fieldset className="m-0 space-y-1.5 border-0 p-0">
        <legend className="label">Clues, reveals and loose threads (optional)</legend>
        {threads.map((thread, i) => (
          <div key={thread.id} className="flex items-center gap-1">
            <select className="field !w-32 !min-h-8 text-xs" aria-label={`Thread ${i + 1} kind`} value={thread.kind} onChange={(e) => setThreads(threads.map((t) => t.id === thread.id ? { ...t, kind: e.target.value as Thread['kind'] } : t))}>
              <option value="clue">Clue</option><option value="reveal">Reveal</option><option value="foreshadowing">Foreshadowing</option><option value="thread">Thread</option>
            </select>
            <input className="field !min-h-8 text-xs" aria-label={`Thread ${i + 1} description`} value={thread.text} maxLength={500} onChange={(e) => setThreads(threads.map((t) => t.id === thread.id ? { ...t, text: e.target.value } : t))} />
            <label className="flex items-center gap-1 text-[11px] text-muted"><input type="checkbox" checked={thread.resolved} onChange={(e) => setThreads(threads.map((t) => t.id === thread.id ? { ...t, resolved: e.target.checked } : t))} />resolved</label>
            <button type="button" className="btn btn-quiet btn-sm btn-icon" aria-label={`Remove thread ${i + 1}`} onClick={() => setThreads(threads.filter((t) => t.id !== thread.id))}><Trash2 size={12} /></button>
          </div>
        ))}
        <button type="button" className="btn btn-sm" onClick={() => setThreads([...threads, { id: crypto.randomUUID(), kind: 'thread', text: '', resolved: false }])}><Plus size={12} />Add</button>
      </fieldset>

      <div className="flex flex-wrap justify-between gap-2 border-t border-line pt-3">
        {aiEnabled ? <button type="button" className="btn" onClick={() => setAsking(true)}><Sparkles size={13} />Brainstorm</button> : <span />}
        <button type="button" className="btn btn-danger" onClick={async () => { if (await confirm({ title: `Delete “${v.title}”?`, message: 'The scene and its links are removed.', danger: true, confirmLabel: 'Delete scene' })) remove.mutate(undefined, { onSuccess: onDeleted }); }}><Trash2 size={13} />Delete</button>
      </div>

      <AiDialog feature="plot" projectId={project.id} open={asking} onOpenChange={setAsking} options={options} preselected={[scene.id]}>
        {(result) => (
          <div className="space-y-2">
            {result.output.ideas.map((idea, i) => (
              <Suggestion key={i} meta={idea.kind} title={idea.title} body={idea.description} actions={<>
                <button type="button" className="btn btn-sm" onClick={async () => {
                  await insertRow('plot_points', { project_id: project.id, title: idea.title.slice(0, 300), description: idea.description, type: 'ai-draft', sequence: (points.data?.length ?? 0) + i + 1 });
                  await points.refetch();
                  toast.success('Saved as a draft plot beat.');
                }}>Save as draft beat</button>
                <CopyButton text={`${idea.title}\n${idea.description}`} />
              </>} />
            ))}
          </div>
        )}
      </AiDialog>
    </div>
  );
}
