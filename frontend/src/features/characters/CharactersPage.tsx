import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { ArrowDown, ArrowUp, Network, Plus, Search, Sparkles, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useCurrentProject } from '../../app/projectContext';
import { EmptyState, ErrorState, Loading, Modal, PageHeader, SaveStatus } from '../../components/ui';
import { useConfirm } from '../../components/ui/confirm';
import { useAutosaveRecord } from '../../components/ui/hooks';
import { ImagePicker } from '../../components/ImagePicker';
import { useAssetUrl } from '../../services/assets';
import { deleteRows, insertRow, reorder, updateRow, useProjectMutation, useRows, useSaveRow } from '../../services/rows';
import { supabase } from '../../services/supabase';
import { unwrap } from '../../services/errors';
import type { Tables } from '../../types/database';
import { AiDialog, CopyButton, Suggestion, useAiEnabled, type ContextOption } from '../ai/AiDialog';
import { RelationshipGraph } from './RelationshipGraph';

type Character = Tables<'characters'>;
type Profile = Record<string, unknown> & { custom?: { label: string; value: string }[] };

const SECTIONS: { id: string; label: string; fields: [string, string, string?][] }[] = [
  { id: 'identity', label: 'Identity', fields: [['identity', 'Identity', 'Full name, aliases, origin, occupation, standing']] },
  { id: 'appearance', label: 'Appearance', fields: [['appearance', 'Appearance']] },
  { id: 'personality', label: 'Personality', fields: [['personality', 'Personality'], ['strengths', 'Strengths'], ['flaws', 'Flaws']] },
  { id: 'motivation', label: 'Motivation', fields: [['motivation', 'What they want'], ['need', 'What they need'], ['fear', 'What they fear']] },
  { id: 'history', label: 'History', fields: [['history', 'History']] },
  { id: 'voice', label: 'Voice', fields: [['voice', 'How they speak']] },
  { id: 'arc', label: 'Arc', fields: [['arcSummary', 'The shape of the change']] },
  { id: 'secrets', label: 'Secrets', fields: [['secrets', 'Secrets'], ['knowledge', 'What they know, and when']] },
  { id: 'relationships', label: 'Relationships', fields: [] },
  { id: 'continuity', label: 'Continuity', fields: [['continuity', 'Continuity notes', 'Details that must stay consistent']] },
  { id: 'custom', label: 'Custom', fields: [] },
];
const ROLES = ['protagonist', 'antagonist', 'supporting', 'minor'];
const RELATION_TYPES = ['family', 'friend', 'enemy', 'lover', 'mentor', 'rival', 'ally', 'suspects', 'protects'];

function Thumb({ character }: { character: Character }) {
  const url = useAssetUrl(character.portrait_asset_id);
  return (
    <span className="grid h-11 w-9 shrink-0 place-items-center overflow-hidden border border-line-strong font-display text-lg text-accent">
      {url.data ? <img src={url.data} alt="" className="h-full w-full object-cover" /> : character.name.slice(0, 1).toUpperCase()}
    </span>
  );
}

function Arc({ character }: { character: Character }) {
  const project = useCurrentProject();
  const milestones = useRows('character_arc_milestones', project.id);
  const scenes = useRows('scenes', project.id);
  const list = (milestones.data ?? []).filter((m) => m.character_id === character.id);
  const [title, setTitle] = useState('');
  const add = useProjectMutation(project.id, (label: string) => insertRow('character_arc_milestones', { project_id: project.id, character_id: character.id, title: label, sequence: list.length + 1 }));
  const change = useProjectMutation(project.id, (args: { id: string; patch: Partial<Tables<'character_arc_milestones'>> }) => updateRow('character_arc_milestones', args.id, args.patch));
  const remove = useProjectMutation(project.id, (id: string) => deleteRows('character_arc_milestones', { id }));
  const move = useProjectMutation(project.id, (ids: string[]) => reorder('character_arc_milestones', project.id, ids));
  const swap = (from: number, to: number) => { const ids = list.map((m) => m.id); [ids[from], ids[to]] = [ids[to]!, ids[from]!]; move.mutate(ids); };

  return (
    <div>
      <h3 className="mb-2 mt-5 text-xl">Journey</h3>
      {list.length === 0 ? <p className="text-sm text-muted">Add as many milestones as the change needs.</p> : null}
      <ol className="m-0 list-none border-l border-line-strong p-0 pl-5">
        {list.map((milestone, index) => (
          <li key={milestone.id} className="relative mb-4">
            <span aria-hidden="true" className="absolute -left-[26px] top-3 h-2.5 w-2.5 rotate-45 border border-brass bg-surface" />
            <div className="flex items-center gap-1">
              <input className="field font-display !text-lg" aria-label={`Milestone ${index + 1} title`} defaultValue={milestone.title} maxLength={200}
                onBlur={(e) => { if (e.target.value.trim() && e.target.value !== milestone.title) change.mutate({ id: milestone.id, patch: { title: e.target.value.trim() } }); }} />
              <button type="button" className="btn btn-sm btn-icon" aria-label={`Move milestone ${index + 1} earlier`} disabled={index === 0} onClick={() => swap(index, index - 1)}><ArrowUp size={12} /></button>
              <button type="button" className="btn btn-sm btn-icon" aria-label={`Move milestone ${index + 1} later`} disabled={index === list.length - 1} onClick={() => swap(index, index + 1)}><ArrowDown size={12} /></button>
              <button type="button" className="btn btn-sm btn-icon" aria-label={`Delete milestone ${index + 1}`} onClick={() => remove.mutate(milestone.id)}><Trash2 size={12} /></button>
            </div>
            <textarea className="field mt-1 !min-h-16" aria-label={`Milestone ${index + 1} description`} defaultValue={milestone.description} maxLength={5000}
              onBlur={(e) => { if (e.target.value !== milestone.description) change.mutate({ id: milestone.id, patch: { description: e.target.value } }); }} />
            <select className="field mt-1 !min-h-8 text-xs" aria-label={`Milestone ${index + 1} linked scene`} value={milestone.linked_scene_id ?? ''} onChange={(e) => change.mutate({ id: milestone.id, patch: { linked_scene_id: e.target.value || null } })}>
              <option value="">No linked scene</option>{scenes.data?.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
            </select>
          </li>
        ))}
      </ol>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (title.trim()) { add.mutate(title.trim()); setTitle(''); } }}>
        <input className="field" aria-label="New milestone" placeholder="New milestone, e.g. First doubt" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
        <button type="submit" className="btn"><Plus size={13} />Add</button>
      </form>
    </div>
  );
}

function Relationships({ character, characters, onSelect }: { character: Character; characters: Character[]; onSelect: (id: string) => void }) {
  const project = useCurrentProject();
  const relationships = useRows('character_relationships', project.id);
  const [draft, setDraft] = useState({ target: '', type: '', directionality: 'mutual', description: '' });
  const add = useProjectMutation(project.id, () => insertRow('character_relationships', {
    project_id: project.id, source_character_id: character.id, target_character_id: draft.target,
    relationship_type: draft.type.trim(), directionality: draft.directionality, description: draft.description,
  }));
  const remove = useProjectMutation(project.id, (id: string) => deleteRows('character_relationships', { id }));
  const name = (id: string) => characters.find((c) => c.id === id)?.name ?? 'Unknown';
  const mine = (relationships.data ?? []).filter((r) => r.source_character_id === character.id || r.target_character_id === character.id);

  return (
    <div className="space-y-4">
      <ul className="m-0 list-none p-0">
        {mine.map((relation) => {
          const other = relation.source_character_id === character.id ? relation.target_character_id : relation.source_character_id;
          const direction = relation.directionality === 'mutual' ? '↔' : relation.source_character_id === character.id ? '→' : '←';
          return (
            <li key={relation.id} className="flex items-start gap-3 border-b border-line py-2">
              <span aria-label={relation.directionality === 'mutual' ? 'mutual' : direction === '→' ? 'towards' : 'from'} role="img" className="text-accent">{direction}</span>
              <div className="min-w-0 flex-1">
                <p className="m-0 text-sm"><span className="stamp">{relation.relationship_type}</span> <button type="button" className="font-display text-lg underline-offset-4 hover:underline" onClick={() => onSelect(other)}>{name(other)}</button></p>
                {relation.description ? <p className="m-0 text-xs text-muted">{relation.description}</p> : null}
              </div>
              <button type="button" className="btn btn-sm btn-icon" aria-label={`Remove relationship with ${name(other)}`} onClick={() => remove.mutate(relation.id)}><Trash2 size={12} /></button>
            </li>
          );
        })}
      </ul>
      {characters.length < 2 ? <p className="text-sm text-muted">Add another character to record a relationship.</p> : (
        <form className="grid gap-2 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); add.mutate(undefined, { onSuccess: () => setDraft({ target: '', type: '', directionality: 'mutual', description: '' }) }); }}>
          <label><span className="label">With</span><select className="field" value={draft.target} onChange={(e) => setDraft({ ...draft, target: e.target.value })}><option value="">Choose…</option>{characters.filter((c) => c.id !== character.id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label><span className="label">Relationship</span><input className="field" list="relation-types" value={draft.type} maxLength={80} onChange={(e) => setDraft({ ...draft, type: e.target.value })} /><datalist id="relation-types">{RELATION_TYPES.map((t) => <option key={t} value={t} />)}</datalist></label>
          <label><span className="label">Direction</span><select className="field" value={draft.directionality} onChange={(e) => setDraft({ ...draft, directionality: e.target.value })}><option value="mutual">Mutual</option><option value="directed">One way, from {character.name}</option></select></label>
          <label><span className="label">Note</span><input className="field" value={draft.description} maxLength={2000} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></label>
          <button type="submit" className="btn sm:col-span-2 sm:justify-self-start" disabled={!draft.target || !draft.type.trim() || add.isPending}><Plus size={13} />Add relationship</button>
        </form>
      )}
    </div>
  );
}

function DeleteCharacter({ character, characters, onClose, onDeleted }: { character: Character; characters: Character[]; onClose: () => void; onDeleted: () => void }) {
  const project = useCurrentProject();
  const relationships = useRows('character_relationships', project.id);
  const scenes = useRows('scenes', project.id);
  const links = useRows('scene_characters', project.id);
  const references = useRows('entity_references', project.id);
  const [reassign, setReassign] = useState('');
  const counts = [
    ['relationship', (relationships.data ?? []).filter((r) => r.source_character_id === character.id || r.target_character_id === character.id).length],
    ['scene appearance', (links.data ?? []).filter((l) => l.character_id === character.id).length],
    ['point-of-view scene', (scenes.data ?? []).filter((s) => s.pov_character_id === character.id).length],
    ['lore link', (references.data ?? []).filter((r) => r.source_id === character.id || r.target_id === character.id).length],
  ].filter(([, n]) => (n as number) > 0) as [string, number][];
  const remove = useProjectMutation(project.id, async () => {
    unwrap(await supabase.rpc('delete_character', { p_character_id: character.id, ...(reassign ? { p_reassign_to: reassign } : {}) }));
  }, 'Character deleted.');

  return (
    <Modal open onOpenChange={(open) => { if (!open) onClose(); }} title={`Delete ${character.name}?`} description="The dossier and its arc are removed permanently.">
      {counts.length ? (
        <div className="space-y-3">
          <p className="text-sm">This character is referenced by:</p>
          <ul className="m-0 pl-5 text-sm">{counts.map(([label, n]) => <li key={label}>{n} {label}{n === 1 ? '' : 's'}</li>)}</ul>
          <label className="block"><span className="label">What should happen to these?</span>
            <select className="field" value={reassign} onChange={(e) => setReassign(e.target.value)}>
              <option value="">Unlink them</option>{characters.filter((c) => c.id !== character.id).map((c) => <option key={c.id} value={c.id}>Reassign to {c.name}</option>)}
            </select>
          </label>
        </div>
      ) : <p className="text-sm">Nothing else refers to this character.</p>}
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button type="button" className="btn btn-danger" disabled={remove.isPending} onClick={() => remove.mutate(undefined, { onSuccess: onDeleted })}>{reassign ? 'Reassign and delete' : counts.length ? 'Unlink and delete' : 'Delete'}</button>
      </div>
    </Modal>
  );
}

function Dossier({ character, characters, onSelect, onDeleted }: { character: Character; characters: Character[]; onSelect: (id: string) => void; onDeleted: () => void }) {
  const project = useCurrentProject();
  const aiEnabled = useAiEnabled();
  const [section, setSection] = useState('identity');
  const [deleting, setDeleting] = useState(false);
  const [asking, setAsking] = useState(false);
  const [tag, setTag] = useState('');
  const scenes = useRows('scenes', project.id);
  const save = useSaveRow('characters', project.id, character.id);
  const form = useAutosaveRecord({
    name: character.name, role: character.role, species: character.species, age: character.age, status: character.status,
    summary: character.summary, tags: character.tags, profile: character.profile,
  }, async (patch) => {
    if (patch.name !== undefined && !patch.name.trim()) delete patch.name;
    await save(patch);
  });
  const values = form.values;
  const profile = (values.profile ?? {}) as Profile;
  const setProfile = (key: string, value: unknown) => form.update({ profile: { ...profile, [key]: value } as Character['profile'] });
  const custom = profile.custom ?? [];
  const active = SECTIONS.find((s) => s.id === section)!;
  const options: ContextOption[] = [{ type: 'character', id: character.id, name: character.name }, ...(scenes.data ?? []).map((s) => ({ type: 'scene' as const, id: s.id, name: s.title }))];

  const addTag = () => {
    const next = tag.trim().slice(0, 40);
    if (next && !values.tags.includes(next)) form.update({ tags: [...values.tags, next] });
    setTag('');
  };

  return (
    <article className="bookplate p-5 sm:p-8" aria-label={`Dossier of ${character.name}`}>
      <div className="relative z-[1]">
        <header className="flex flex-col gap-5 border-b border-line-strong pb-5 sm:flex-row">
          <ImagePicker projectId={project.id} bucket="character-portraits" target="character" targetId={character.id} assetId={character.portrait_asset_id} label="Portrait" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="eyebrow">Dossier</p>
              <SaveStatus phase={form.state.phase} savedAt={form.state.savedAt} onRetry={form.retry} />
            </div>
            <input aria-label="Character name" className="w-full border-0 border-b border-transparent bg-transparent font-display text-4xl text-fg focus:border-brass focus:outline-none" value={values.name} maxLength={200} onChange={(e) => form.update({ name: e.target.value })} />
            <input aria-label="One-line hook" className="field italic" placeholder="A concise hook: who are they, and what is at stake?" value={values.summary} maxLength={2000} onChange={(e) => form.update({ summary: e.target.value })} />
            <div className="grid gap-2 sm:grid-cols-4">
              <label><span className="label">Role</span><input className="field" list="roles" value={values.role} maxLength={80} onChange={(e) => form.update({ role: e.target.value })} /><datalist id="roles">{ROLES.map((r) => <option key={r} value={r} />)}</datalist></label>
              <label><span className="label">Species</span><input className="field" value={values.species ?? ''} maxLength={120} onChange={(e) => form.update({ species: e.target.value || null })} /></label>
              <label><span className="label">Age</span><input className="field" type="number" min={0} max={1000000} value={values.age ?? ''} onChange={(e) => form.update({ age: e.target.value === '' ? null : Math.max(0, Math.round(Number(e.target.value))) })} /></label>
              <label><span className="label">Status</span><input className="field" placeholder="alive, missing…" value={values.status} maxLength={80} onChange={(e) => form.update({ status: e.target.value })} /></label>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {values.tags.map((t) => <button key={t} type="button" className="stamp" aria-label={`Remove tag ${t}`} onClick={() => form.update({ tags: values.tags.filter((x) => x !== t) })}>{t} ×</button>)}
              <input aria-label="Add tag" className="field !min-h-8 !w-32 text-xs" placeholder="Add tag" value={tag} onChange={(e) => setTag(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTag(); } }} onBlur={addTag} />
            </div>
          </div>
        </header>

        <div role="tablist" aria-label="Dossier sections" className="flex flex-wrap gap-1 border-b border-line py-2">
          {SECTIONS.map((s) => <button key={s.id} type="button" role="tab" id={`tab-${s.id}`} aria-selected={section === s.id} aria-controls="dossier-panel" className="btn btn-sm btn-quiet shrink-0" data-active={section === s.id} onClick={() => setSection(s.id)}>{s.label}</button>)}
        </div>
        <div id="dossier-panel" role="tabpanel" aria-labelledby={`tab-${section}`} className="space-y-4 py-4">
          {active.fields.map(([key, label, hint]) => (
            <label key={key} className="block"><span className="label">{label}</span><textarea className="field" rows={active.fields.length > 1 ? 3 : 7} placeholder={hint} maxLength={20000} value={String(profile[key] ?? '')} onChange={(e) => setProfile(key, e.target.value)} /></label>
          ))}
          {section === 'arc' ? <Arc character={character} /> : null}
          {section === 'relationships' ? <Relationships character={character} characters={characters} onSelect={onSelect} /> : null}
          {section === 'custom' ? (
            <div className="space-y-2">
              {custom.map((field, i) => (
                <div key={i} className="flex gap-2">
                  <input className="field max-w-48" aria-label={`Custom field ${i + 1} name`} value={field.label} maxLength={80} onChange={(e) => setProfile('custom', custom.map((f, n) => n === i ? { ...f, label: e.target.value } : f))} />
                  <input className="field" aria-label={`Custom field ${i + 1} value`} value={field.value} maxLength={4000} onChange={(e) => setProfile('custom', custom.map((f, n) => n === i ? { ...f, value: e.target.value } : f))} />
                  <button type="button" className="btn btn-icon" aria-label={`Remove custom field ${i + 1}`} onClick={() => setProfile('custom', custom.filter((_, n) => n !== i))}><Trash2 size={13} /></button>
                </div>
              ))}
              <button type="button" className="btn btn-sm" onClick={() => setProfile('custom', [...custom, { label: '', value: '' }])}><Plus size={12} />Add field</button>
            </div>
          ) : null}
        </div>

        <footer className="flex flex-wrap justify-between gap-2 border-t border-line pt-4">
          {aiEnabled ? <button type="button" className="btn" onClick={() => setAsking(true)}><Sparkles size={13} />Develop with AI</button> : <span />}
          <button type="button" className="btn btn-danger" onClick={() => setDeleting(true)}><Trash2 size={13} />Delete character</button>
        </footer>
      </div>
      {deleting ? <DeleteCharacter character={character} characters={characters} onClose={() => setDeleting(false)} onDeleted={() => { setDeleting(false); onDeleted(); }} /> : null}
      <AiDialog feature="character" projectId={project.id} open={asking} onOpenChange={setAsking} options={options} preselected={[character.id]}>
        {(result) => (
          <div className="space-y-2">
            {result.output.prompts.map((item, i) => (
              <Suggestion key={i} meta={item.area} title={item.question} body={item.suggestion} actions={<>
                <button type="button" className="btn btn-sm" onClick={() => { setProfile('continuity', `${String(profile.continuity ?? '')}${profile.continuity ? '\n\n' : ''}[AI draft · ${item.area}] ${item.question} ${item.suggestion}`); toast.success('Added to continuity notes as a draft.'); }}>Save as draft note</button>
                <CopyButton text={`${item.question}\n${item.suggestion}`} />
              </>} />
            ))}
          </div>
        )}
      </AiDialog>
    </article>
  );
}

export function CharactersPage() {
  const project = useCurrentProject();
  const [params, setParams] = useSearchParams();
  const confirm = useConfirm();
  const aiEnabled = useAiEnabled();
  const query = useRows('characters', project.id);
  const relationships = useRows('character_relationships', project.id);
  const [search, setSearch] = useState('');
  const [map, setMap] = useState(false);
  const [naming, setNaming] = useState(false);

  const characters = query.data ?? [];
  const selected = characters.find((c) => c.id === params.get('select')) ?? (params.get('select') ? undefined : characters[0]);
  const select = (id: string) => { setMap(false); setParams({ select: id }); };
  const shown = useMemo(() => (query.data ?? []).filter((c) => `${c.name} ${c.role} ${c.status} ${c.tags.join(' ')}`.toLowerCase().includes(search.toLowerCase())), [query.data, search]);

  const create = useProjectMutation(project.id, (name: string) => insertRow('characters', { project_id: project.id, name, sort_order: characters.length + 1 }));
  const add = (name = 'Unnamed character') => create.mutate(name, { onSuccess: (row) => select(row.id) });

  if (query.isPending) return <Loading label="Opening the archive" />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <div className="page-enter">
      <PageHeader eyebrow="Portrait archive" title="Characters" description="Dossiers, arcs and the ties between people." actions={<>
        {aiEnabled ? <button type="button" className="btn" onClick={() => setNaming(true)}><Sparkles size={13} />Name ideas</button> : null}
        <button type="button" className="btn" aria-pressed={map} onClick={() => setMap((v) => !v)}><Network size={14} />Relationship map</button>
        <button type="button" className="btn btn-primary" disabled={create.isPending} onClick={() => add()}><Plus size={14} />New character</button>
      </>} />
      {characters.length === 0 ? (
        <EmptyState title="The archive is empty" action={<button type="button" className="btn btn-primary" onClick={() => add()}>Open the first dossier</button>}>Start with a name. Every other field is optional.</EmptyState>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[270px_minmax(0,1fr)]">
          <aside aria-label="Character list" className="lg:sticky lg:top-20 lg:self-start">
            <label className="relative block"><span className="sr-only">Search characters</span><Search size={13} className="absolute left-3 top-3 text-muted" aria-hidden="true" /><input className="field pl-9" placeholder="Search characters" value={search} onChange={(e) => setSearch(e.target.value)} /></label>
            <ul className="m-0 mt-2 max-h-64 list-none overflow-y-auto p-0 lg:max-h-[calc(100vh-13rem)]">
              {shown.map((character) => (
                <li key={character.id}>
                  <button type="button" className="index-row" aria-current={character.id === selected?.id} onClick={() => select(character.id)}>
                    <Thumb character={character} />
                    <span className="min-w-0"><span className="block truncate font-display text-lg leading-tight">{character.name}</span><span className="meta block text-[9.5px]">{character.role}{character.status ? ` · ${character.status}` : ''}</span></span>
                  </button>
                </li>
              ))}
              {shown.length === 0 ? <li className="p-3 text-sm text-muted">No one matches.</li> : null}
            </ul>
          </aside>
          <div className="min-w-0">
            {map ? (
              <section className="panel p-4" aria-label="Relationship map"><RelationshipGraph characters={characters} relationships={relationships.data ?? []} selectedId={selected?.id} onSelect={select} /></section>
            ) : selected ? (
              <Dossier key={selected.id} character={selected} characters={characters} onSelect={select} onDeleted={() => setParams({})} />
            ) : <EmptyState title="Dossier not found">It may have been deleted. Choose another from the list.</EmptyState>}
          </div>
        </div>
      )}
      <AiDialog feature="names" projectId={project.id} open={naming} onOpenChange={setNaming} options={characters.map((c) => ({ type: 'character', id: c.id, name: c.name }))}>
        {(result) => (
          <ul className="m-0 list-none p-0">
            {result.output.names.map((item) => (
              <li key={item.name} className="flex flex-wrap items-center gap-2 border-b border-line py-2">
                <span className="flex-1"><span className="font-display text-xl">{item.name}</span><span className="block text-xs text-muted">{item.note}</span></span>
                <button type="button" className="btn btn-sm" onClick={async () => { if (await confirm({ title: `Create “${item.name}”?`, message: 'A new, empty dossier with this name is added.', confirmLabel: 'Create' })) { add(item.name); setNaming(false); } }}>Create dossier</button>
                <CopyButton text={item.name} />
              </li>
            ))}
          </ul>
        )}
      </AiDialog>
    </div>
  );
}
