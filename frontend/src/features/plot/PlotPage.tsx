import { useMemo, useState, type DragEvent } from 'react';
import { useSearchParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Columns3, GitCommitVertical, ListTree, Plus, Trash2, X } from 'lucide-react';
import { useCurrentProject } from '../../app/projectContext';
import { EmptyState, ErrorState, Loading, Modal, PageHeader } from '../../components/ui';
import { useMediaQuery } from '../../components/ui/hooks';
import { useConfirm } from '../../components/ui/confirm';
import { deleteRows, insertRow, reorder, updateRow, useProjectMutation, useRows } from '../../services/rows';
import { projectKey, projectSettings, updateProject, type ProjectSettings } from '../../services/projects';
import { preferencesOf, useProfile, useUpdateProfile, type Preferences } from '../../services/profile';
import type { Tables } from '../../types/database';
import { useUser } from '../auth/AuthProvider';
import { DEFAULT_SCENE_STATUSES } from '../settings/constants';
import { SceneInspector } from './SceneInspector';
import { hasOpenThread, threadsOf } from './threads';

type Scene = Tables<'scenes'>;
type Names = { chapter: (id: string | null) => string; character: (id: string | null) => string; entry: (id: string | null) => string };

const TEMPLATES: Record<string, string[]> = {
  'Three acts': ['Setup', 'Inciting incident', 'First turn', 'Midpoint', 'Second turn', 'Climax', 'Resolution'],
  'Mystery': ['The discovery', 'First theory', 'A clue that does not fit', 'False solution', 'The true pattern', 'Confrontation'],
  'Romance': ['Meeting', 'Attraction and resistance', 'Deepening', 'Rupture', 'Choice', 'Union or parting'],
};

function SceneCard({ scene, names, selected, onOpen, actions, drag }: {
  scene: Scene; names: Names; selected: boolean; onOpen: () => void; actions?: React.ReactNode;
  drag?: { onDragStart: () => void; onDrop: (e: DragEvent) => void };
}) {
  return (
    <li className={`group relative border bg-raised ${selected ? 'border-brass' : 'border-line-strong'}`} draggable={Boolean(drag)} onDragStart={drag?.onDragStart} onDragOver={(e) => e.preventDefault()} onDrop={drag?.onDrop}>
      <button type="button" className="block w-full p-3 text-left" onClick={onOpen} aria-current={selected}>
        <span className="flex justify-between gap-2"><span className="stamp">{scene.status}</span>{hasOpenThread(scene.threads) ? <span className="stamp stamp-danger">open thread</span> : null}</span>
        <span className="mt-2 block font-display text-xl leading-tight">{scene.title}</span>
        {scene.summary ? <span className="mt-1 line-clamp-2 block text-xs text-muted">{scene.summary}</span> : null}
        <span className="meta mt-2 block text-[9.5px]">{[names.character(scene.pov_character_id), names.entry(scene.location_entry_id), scene.in_world_time].filter(Boolean).join(' · ') || names.chapter(scene.chapter_id)}</span>
      </button>
      {actions ? <div className="flex justify-end gap-0.5 border-t border-line px-1">{actions}</div> : null}
    </li>
  );
}

function StructureGuide() {
  const project = useCurrentProject();
  const client = useQueryClient();
  const confirm = useConfirm();
  const settings = projectSettings(project);
  const guide = settings.structureGuide ?? [];
  const [title, setTitle] = useState('');
  const save = useProjectMutation(project.id, async (structureGuide: NonNullable<ProjectSettings['structureGuide']>) => {
    const updated = await updateProject(project.id, { settings: { ...settings, structureGuide } });
    client.setQueryData(projectKey(project.id), updated);
  });
  const apply = async (name: string) => {
    if (guide.length && !(await confirm({ title: `Replace your guide with “${name}”?`, message: 'Your current guide steps are removed. Scenes and beats are not affected.', confirmLabel: 'Replace' }))) return;
    save.mutate(TEMPLATES[name]!.map((step) => ({ id: crypto.randomUUID(), title: step, note: '', done: false })));
  };
  const patch = (id: string, change: object) => save.mutate(guide.map((s) => s.id === id ? { ...s, ...change } : s));

  return (
    <section className="panel p-4" aria-labelledby="guide-heading">
      <h2 id="guide-heading" className="text-xl">Structure guide</h2>
      <p className="mb-3 text-xs text-muted">Optional. Shape it to your book, or ignore it.</p>
      <ol className="m-0 list-none p-0">
        {guide.map((step, i) => (
          <li key={step.id} className="flex items-start gap-2 border-b border-line py-1.5">
            <input type="checkbox" className="mt-2" aria-label={`${step.title} addressed`} checked={step.done} onChange={(e) => patch(step.id, { done: e.target.checked })} />
            <div className="min-w-0 flex-1">
              <input className="w-full bg-transparent font-display text-lg" aria-label={`Step ${i + 1}`} defaultValue={step.title} maxLength={120} onBlur={(e) => { if (e.target.value !== step.title) patch(step.id, { title: e.target.value }); }} />
              <input className="w-full bg-transparent text-xs text-muted" aria-label={`Note for ${step.title}`} placeholder="Note" defaultValue={step.note} maxLength={500} onBlur={(e) => { if (e.target.value !== step.note) patch(step.id, { note: e.target.value }); }} />
            </div>
            <button type="button" className="btn btn-quiet btn-sm btn-icon" aria-label={`Remove ${step.title}`} onClick={() => save.mutate(guide.filter((s) => s.id !== step.id))}><X size={12} /></button>
          </li>
        ))}
      </ol>
      <form className="mt-2 flex gap-1" onSubmit={(e) => { e.preventDefault(); if (title.trim()) { save.mutate([...guide, { id: crypto.randomUUID(), title: title.trim(), note: '', done: false }]); setTitle(''); } }}>
        <input className="field !min-h-8 text-xs" aria-label="New guide step" placeholder="Add a step" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
        <button type="submit" className="btn btn-sm">Add</button>
      </form>
      <p className="meta mt-3 text-[9.5px]">Start from</p>
      <div className="mt-1 flex flex-wrap gap-1">{Object.keys(TEMPLATES).map((name) => <button key={name} type="button" className="btn btn-sm" onClick={() => void apply(name)}>{name}</button>)}</div>
    </section>
  );
}

function Outline({ scenes, onOpen }: { scenes: Scene[]; onOpen: (id: string) => void }) {
  const project = useCurrentProject();
  const confirm = useConfirm();
  const points = useRows('plot_points', project.id);
  const links = useRows('plot_point_scenes', project.id);
  const [title, setTitle] = useState('');
  const list = points.data ?? [];
  const add = useProjectMutation(project.id, (label: string) => insertRow('plot_points', { project_id: project.id, title: label, sequence: list.length + 1 }));
  const change = useProjectMutation(project.id, (args: { id: string; patch: Partial<Tables<'plot_points'>> }) => updateRow('plot_points', args.id, args.patch));
  const remove = useProjectMutation(project.id, (id: string) => deleteRows('plot_points', { id }));
  const move = useProjectMutation(project.id, (ids: string[]) => reorder('plot_points', project.id, ids));
  const swap = (from: number, to: number) => { const ids = list.map((p) => p.id); [ids[from], ids[to]] = [ids[to]!, ids[from]!]; move.mutate(ids); };
  const acts = [...new Set(list.map((p) => p.act))].sort((a, b) => (a ?? 99) - (b ?? 99));

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_280px]">
      <div>
        <form className="mb-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (title.trim()) { add.mutate(title.trim()); setTitle(''); } }}>
          <input className="field" aria-label="New plot beat" placeholder="New plot beat" value={title} maxLength={300} onChange={(e) => setTitle(e.target.value)} />
          <button type="submit" className="btn"><Plus size={13} />Add beat</button>
        </form>
        {list.length === 0 ? <p className="text-sm text-muted">Beats are the turns of your story. Link scenes to them from each scene’s inspector.</p> : null}
        {acts.map((act) => (
          <section key={act ?? 'none'} className="mb-6">
            <h2 className="eyebrow border-b border-line-strong pb-1">{act ? `Act ${act}` : 'Unplaced'}</h2>
            <ol className="m-0 list-none p-0">
              {list.filter((p) => p.act === act).map((point) => {
                const index = list.indexOf(point);
                const linked = scenes.filter((s) => (links.data ?? []).some((l) => l.plot_point_id === point.id && l.scene_id === s.id));
                return (
                  <li key={point.id} className="border-b border-line py-3">
                    <div className="flex items-center gap-1">
                      <span className="w-6 font-display text-lg text-accent">{index + 1}</span>
                      <input className="min-w-0 flex-1 bg-transparent font-display text-2xl" aria-label="Beat title" defaultValue={point.title} maxLength={300} onBlur={(e) => { if (e.target.value.trim() && e.target.value !== point.title) change.mutate({ id: point.id, patch: { title: e.target.value.trim() } }); }} />
                      {point.type === 'ai-draft' ? <span className="stamp">AI draft</span> : null}
                      <input className="field !w-16 !min-h-8 text-xs" type="number" min={1} max={20} aria-label="Act" placeholder="Act" defaultValue={point.act ?? ''} onBlur={(e) => change.mutate({ id: point.id, patch: { act: e.target.value ? Math.min(20, Math.max(1, Number(e.target.value))) : null } })} />
                      <button type="button" className="btn btn-quiet btn-sm btn-icon" aria-label={`Move beat ${index + 1} earlier`} disabled={index === 0} onClick={() => swap(index, index - 1)}><ArrowUp size={12} /></button>
                      <button type="button" className="btn btn-quiet btn-sm btn-icon" aria-label={`Move beat ${index + 1} later`} disabled={index === list.length - 1} onClick={() => swap(index, index + 1)}><ArrowDown size={12} /></button>
                      <button type="button" className="btn btn-quiet btn-sm btn-icon" aria-label={`Delete beat ${point.title}`} onClick={async () => { if (await confirm({ title: `Delete “${point.title}”?`, message: 'Linked scenes remain.', danger: true, confirmLabel: 'Delete beat' })) remove.mutate(point.id); }}><Trash2 size={12} /></button>
                    </div>
                    <textarea className="field mt-1 !min-h-12" aria-label="Beat description" defaultValue={point.description} maxLength={10000} onBlur={(e) => { if (e.target.value !== point.description) change.mutate({ id: point.id, patch: { description: e.target.value } }); }} />
                    {linked.length ? <p className="m-0 mt-1 flex flex-wrap gap-1.5">{linked.map((s) => <button key={s.id} type="button" className="btn btn-sm" onClick={() => onOpen(s.id)}>{s.title}</button>)}</p> : null}
                  </li>
                );
              })}
            </ol>
          </section>
        ))}
      </div>
      <StructureGuide />
    </div>
  );
}

export function PlotPage() {
  const project = useCurrentProject();
  const user = useUser();
  const profile = useProfile(user.id);
  const updateProfile = useUpdateProfile(user.id);
  const [params, setParams] = useSearchParams();
  const wide = useMediaQuery('(min-width: 1280px)');
  const scenesQuery = useRows('scenes', project.id);
  const chapters = useRows('chapters', project.id);
  const characters = useRows('characters', project.id);
  const entries = useRows('world_entries', project.id);
  const cast = useRows('scene_characters', project.id);
  const points = useRows('plot_points', project.id);
  const pointLinks = useRows('plot_point_scenes', project.id);
  const view = preferencesOf(profile.data).plotView;
  const [groupBy, setGroupBy] = useState<'chapter' | 'act'>('chapter');
  const [filters, setFilters] = useState({ act: '', chapter: '', pov: '', character: '', location: '', status: '', unresolved: false });
  const [dragging, setDragging] = useState<string>();

  const scenes = useMemo(() => scenesQuery.data ?? [], [scenesQuery.data]);
  const selected = scenes.find((s) => s.id === params.get('scene'));
  const open = (id: string) => setParams({ scene: id });
  const close = () => setParams({});

  const names: Names = {
    chapter: (id) => { const c = chapters.data?.find((x) => x.id === id); return c ? `Chapter ${c.number}` : ''; },
    character: (id) => characters.data?.find((c) => c.id === id)?.name ?? '',
    entry: (id) => entries.data?.find((c) => c.id === id)?.name ?? '',
  };

  const filtered = scenes.filter((s) =>
    (!filters.act || String(s.act) === filters.act) && (!filters.chapter || s.chapter_id === filters.chapter) && (!filters.pov || s.pov_character_id === filters.pov)
    && (!filters.location || s.location_entry_id === filters.location) && (!filters.status || s.status === filters.status)
    && (!filters.character || s.pov_character_id === filters.character || (cast.data ?? []).some((l) => l.scene_id === s.id && l.character_id === filters.character))
    && (!filters.unresolved || hasOpenThread(s.threads)));
  const filtering = Object.values(filters).some(Boolean);

  const add = useProjectMutation(project.id, (placement: Partial<Pick<Scene, 'chapter_id' | 'act'>>) =>
    insertRow('scenes', { project_id: project.id, title: 'Untitled scene', sort_order: scenes.length + 1, ...placement }));
  const addScene = (placement: Partial<Pick<Scene, 'chapter_id' | 'act'>> = {}) => add.mutate(placement, { onSuccess: (row) => open(row.id) });
  const order = useProjectMutation(project.id, async ({ ids, moved, placement }: { ids: string[]; moved?: string; placement?: Partial<Scene> }) => {
    if (moved && placement) await updateRow('scenes', moved, placement);
    await reorder('scenes', project.id, ids);
  });
  const chronology = useProjectMutation(project.id, async (ids: string[]) => {
    for (const [index, id] of ids.entries()) await updateRow('scenes', id, { chronology_order: index + 1 });
  });

  const groups = groupBy === 'chapter'
    ? [...(chapters.data ?? []).map((c) => ({ key: c.id, label: `Chapter ${c.number}${c.title ? ` · ${c.title}` : ''}`, placement: { chapter_id: c.id as string | null } as Partial<Scene>, match: (s: Scene) => s.chapter_id === c.id })),
      { key: 'none', label: 'Not yet in a chapter', placement: { chapter_id: null } as Partial<Scene>, match: (s: Scene) => !s.chapter_id }]
    : [...[1, 2, 3, ...new Set(scenes.map((s) => s.act).filter((a): a is number => Boolean(a) && a! > 3))].map((act) => ({ key: `act${act}`, label: `Act ${act}`, placement: { act } as Partial<Scene>, match: (s: Scene) => s.act === act })),
      { key: 'none', label: 'No act', placement: { act: null } as Partial<Scene>, match: (s: Scene) => !s.act }];

  /** Places a scene before another (or at the end of a group), changing its group if needed. */
  const place = (id: string, placement: Partial<Scene>, beforeId?: string) => {
    const ids = scenes.map((s) => s.id).filter((other) => other !== id);
    const at = beforeId ? ids.indexOf(beforeId) : ids.length;
    ids.splice(at, 0, id);
    order.mutate({ ids, moved: id, placement });
  };
  const nudge = (group: Scene[], index: number, delta: number) => {
    const ids = scenes.map((s) => s.id);
    const a = ids.indexOf(group[index]!.id);
    const b = ids.indexOf(group[index + delta]!.id);
    [ids[a], ids[b]] = [ids[b]!, ids[a]!];
    order.mutate({ ids });
  };

  const timeline = [...filtered].sort((a, b) => (a.chronology_order ?? 1e9) - (b.chronology_order ?? 1e9) || a.sort_order - b.sort_order);
  const moveInTime = (index: number, delta: number) => {
    const ids = [...scenes].sort((a, b) => (a.chronology_order ?? 1e9) - (b.chronology_order ?? 1e9) || a.sort_order - b.sort_order).map((s) => s.id);
    const a = ids.indexOf(timeline[index]!.id);
    const b = ids.indexOf(timeline[index + delta]!.id);
    [ids[a], ids[b]] = [ids[b]!, ids[a]!];
    chronology.mutate(ids);
  };

  if (scenesQuery.isPending) return <Loading label="Laying out the cards" />;
  if (scenesQuery.error) return <ErrorState error={scenesQuery.error} onRetry={() => void scenesQuery.refetch()} />;

  const select = (key: keyof typeof filters, label: string, options: [string, string][]) => (
    <select className="field !min-h-8 !w-auto text-xs" aria-label={`Filter by ${label}`} value={String(filters[key])} onChange={(e) => setFilters({ ...filters, [key]: e.target.value })}>
      <option value="">{label}</option>{options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
    </select>
  );

  return (
    <div className="page-enter">
      <PageHeader eyebrow="Story architecture" title="Plot Studio" description="Scenes in the order you tell them, the order they happen, and the shape they make."
        actions={<button type="button" className="btn btn-primary" onClick={() => addScene()} disabled={add.isPending}><Plus size={14} />New scene</button>} />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label="Plot view" className="mr-2 flex">
          {([['board', 'Scene board', Columns3], ['timeline', 'Timeline', GitCommitVertical], ['outline', 'Outline', ListTree]] as [Preferences['plotView'], string, typeof Columns3][]).map(([value, label, Icon]) => (
            <button key={value} type="button" role="tab" aria-selected={view === value} className="btn btn-sm" data-active={view === value} onClick={() => updateProfile.mutate({ preferences: { plotView: value } })}><Icon size={13} />{label}</button>
          ))}
        </div>
        {view !== 'outline' ? (
          <>
            {select('act', 'Act', [...new Set(scenes.map((s) => s.act).filter(Boolean))].sort().map((a) => [String(a), `Act ${a}`]))}
            {select('chapter', 'Chapter', (chapters.data ?? []).map((c) => [c.id, `${c.number}. ${c.title || 'Untitled'}`]))}
            {select('pov', 'Point of view', (characters.data ?? []).map((c) => [c.id, c.name]))}
            {select('character', 'Character', (characters.data ?? []).map((c) => [c.id, c.name]))}
            {select('location', 'Location', (entries.data ?? []).filter((e) => scenes.some((s) => s.location_entry_id === e.id)).map((e) => [e.id, e.name]))}
            {select('status', 'Status', [...new Set([...(projectSettings(project).sceneStatuses ?? DEFAULT_SCENE_STATUSES), ...scenes.map((s) => s.status)])].map((s) => [s, s]))}
            <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" checked={filters.unresolved} onChange={(e) => setFilters({ ...filters, unresolved: e.target.checked })} />Open threads</label>
            {filtering ? <button type="button" className="btn btn-quiet btn-sm" onClick={() => setFilters({ act: '', chapter: '', pov: '', character: '', location: '', status: '', unresolved: false })}><X size={12} />Clear</button> : null}
          </>
        ) : null}
        {view === 'board' ? <label className="ml-auto flex items-center gap-1.5 text-xs">Group by<select className="field !min-h-8 !w-auto text-xs" value={groupBy} onChange={(e) => setGroupBy(e.target.value as 'chapter' | 'act')}><option value="chapter">Chapter</option><option value="act">Act</option></select></label> : null}
      </div>

      <div className={selected && wide ? 'grid grid-cols-[minmax(0,1fr)_400px] gap-6' : ''}>
        <div className="min-w-0">
          {view === 'outline' ? <Outline scenes={scenes} onOpen={open} />
            : scenes.length === 0 ? (
              <EmptyState title="No scenes on the table" action={<button type="button" className="btn btn-primary" onClick={() => addScene()}>Write the first card</button>}>A card can be a single line. Fill in the rest when it helps.</EmptyState>
            ) : view === 'board' ? (
              <div className="space-y-7">
                {groups.map((group) => {
                  const items = filtered.filter(group.match);
                  if (!items.length && (group.key === 'none' || filtering)) return null;
                  return (
                    <section key={group.key} aria-label={group.label} onDragOver={(e) => e.preventDefault()} onDrop={() => { if (dragging) place(dragging, group.placement); setDragging(undefined); }}>
                      <div className="mb-2 flex items-center gap-3 border-b border-line-strong pb-1">
                        <h2 className="text-xl">{group.label}</h2>
                        <button type="button" className="btn btn-quiet btn-sm ml-auto" onClick={() => addScene(group.placement)}><Plus size={12} />Add</button>
                      </div>
                      <ul className="m-0 grid list-none gap-3 p-0" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))' }}>
                        {items.map((scene, index) => (
                          <SceneCard key={scene.id} scene={scene} names={names} selected={scene.id === selected?.id} onOpen={() => open(scene.id)}
                            drag={{ onDragStart: () => setDragging(scene.id), onDrop: (e) => { e.stopPropagation(); if (dragging && dragging !== scene.id) place(dragging, group.placement, scene.id); setDragging(undefined); } }}
                            actions={<>
                              <button type="button" className="btn btn-quiet btn-sm !min-w-7 !px-1" aria-label={`Move ${scene.title} earlier`} disabled={index === 0} onClick={() => nudge(items, index, -1)}><ArrowUp size={11} /></button>
                              <button type="button" className="btn btn-quiet btn-sm !min-w-7 !px-1" aria-label={`Move ${scene.title} later`} disabled={index === items.length - 1} onClick={() => nudge(items, index, 1)}><ArrowDown size={11} /></button>
                            </>} />
                        ))}
                      </ul>
                      {!items.length ? <p className="text-xs text-muted">Drag a card here, or add one.</p> : null}
                    </section>
                  );
                })}
              </div>
            ) : (
              <ol className="relative m-0 ml-3 list-none border-l border-brass-muted p-0" aria-label="Chronology">
                {timeline.map((scene, index) => {
                  const beats = (points.data ?? []).filter((p) => (pointLinks.data ?? []).some((l) => l.scene_id === scene.id && l.plot_point_id === p.id));
                  return (
                    <li key={scene.id} className="relative grid gap-2 pb-5 pl-6 sm:grid-cols-[150px_1fr]">
                      <span aria-hidden="true" className="absolute -left-[5px] top-4 h-2.5 w-2.5 rotate-45 bg-brass" />
                      <div>
                        <p className="m-0 font-display text-lg italic">{scene.in_world_time || 'Undated'}</p>
                        <div className="flex gap-0.5">
                          <button type="button" className="btn btn-quiet btn-sm !min-w-7 !px-1" aria-label={`${scene.title} happens earlier`} disabled={index === 0 || chronology.isPending} onClick={() => moveInTime(index, -1)}><ArrowUp size={11} /></button>
                          <button type="button" className="btn btn-quiet btn-sm !min-w-7 !px-1" aria-label={`${scene.title} happens later`} disabled={index === timeline.length - 1 || chronology.isPending} onClick={() => moveInTime(index, 1)}><ArrowDown size={11} /></button>
                        </div>
                      </div>
                      <div>
                        {beats.map((b) => <p key={b.id} className="eyebrow mb-1">{b.title}</p>)}
                        <ul className="m-0 list-none p-0"><SceneCard scene={scene} names={names} selected={scene.id === selected?.id} onOpen={() => open(scene.id)} /></ul>
                        {threadsOf(scene.threads).filter((t) => !t.resolved && t.text).map((t) => <p key={t.id} className="m-0 mt-1 text-xs text-danger">{t.kind}: {t.text}</p>)}
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
        </div>
        {selected && wide ? (
          <aside aria-label="Scene inspector" className="panel sticky top-20 max-h-[calc(100vh-6rem)] self-start overflow-y-auto p-4">
            <button type="button" className="btn btn-quiet btn-sm mb-2" onClick={close}><X size={13} />Close</button>
            <SceneInspector key={selected.id} scene={selected} onDeleted={close} />
          </aside>
        ) : null}
      </div>
      <Modal open={Boolean(selected) && !wide} onOpenChange={(value) => { if (!value) close(); }} title="Scene details">
        {selected ? <SceneInspector key={selected.id} scene={selected} onDeleted={close} /> : null}
      </Modal>
    </div>
  );
}
