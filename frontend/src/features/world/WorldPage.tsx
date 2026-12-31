import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Download, Plus, Search, Sparkles, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { useCurrentProject } from '../../app/projectContext';
import { EmptyState, ErrorState, Loading, PageHeader, SaveStatus } from '../../components/ui';
import { useConfirm } from '../../components/ui/confirm';
import { useAutosaveRecord } from '../../components/ui/hooks';
import { ImagePicker } from '../../components/ImagePicker';
import { deleteRows, insertRow, useProjectMutation, useRows, useSaveRow } from '../../services/rows';
import { formatAgo, slugify } from '../../lib/format';
import type { Tables } from '../../types/database';
import { isMapDocument } from '../maps/mapModel';
import { AiDialog, CopyButton, Suggestion, useAiEnabled, type ContextOption } from '../ai/AiDialog';
import { StoryBibleDialog } from '../export/StoryBibleDialog';

type Entry = Tables<'world_entries'>;
type Category = Tables<'world_categories'>;
const RECENT = 'recent';

function EntryLinks({ entry, entries }: { entry: Entry; entries: Entry[] }) {
  const project = useCurrentProject();
  const links = useRows('world_entry_links', project.id);
  const [target, setTarget] = useState('');
  const [type, setType] = useState('related');
  const mine = (links.data ?? []).filter((l) => l.source_entry_id === entry.id || l.target_entry_id === entry.id);
  const add = useProjectMutation(project.id, () => insertRow('world_entry_links', { project_id: project.id, source_entry_id: entry.id, target_entry_id: target, relationship_type: type.trim() || 'related' }));
  const remove = useProjectMutation(project.id, (id: string) => deleteRows('world_entry_links', { id }));

  return (
    <section>
      <h3 className="mb-1 text-xl">Related entries</h3>
      <ul className="m-0 list-none p-0">
        {mine.map((link) => {
          const otherId = link.source_entry_id === entry.id ? link.target_entry_id : link.source_entry_id;
          const other = entries.find((e) => e.id === otherId);
          return (
            <li key={link.id} className="flex items-center gap-2 border-b border-line py-1.5 text-sm">
              <span className="stamp">{link.relationship_type}</span>
              <Link className="flex-1 font-display text-lg no-underline hover:text-accent" to={`?entry=${otherId}`}>{other?.name ?? 'Entry'}</Link>
              <button type="button" className="btn btn-quiet btn-sm btn-icon" aria-label={`Unlink ${other?.name}`} onClick={() => remove.mutate(link.id)}><X size={12} /></button>
            </li>
          );
        })}
      </ul>
      {entries.length > 1 ? (
        <form className="mt-2 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); add.mutate(undefined, { onSuccess: () => setTarget('') }); }}>
          <select className="field !w-auto flex-1" aria-label="Entry to link" value={target} onChange={(e) => setTarget(e.target.value)}><option value="">Link an entry…</option>{entries.filter((e) => e.id !== entry.id).map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select>
          <input className="field !w-36" aria-label="Relationship" value={type} maxLength={80} onChange={(e) => setType(e.target.value)} />
          <button type="submit" className="btn" disabled={!target}>Link</button>
        </form>
      ) : null}
    </section>
  );
}

/** Everything in the project that points at this entry. */
function Backlinks({ entry }: { entry: Entry }) {
  const project = useCurrentProject();
  const references = useRows('entity_references', project.id);
  const scenes = useRows('scenes', project.id);
  const characters = useRows('characters', project.id);
  const chapters = useRows('chapters', project.id);
  const maps = useRows('maps', project.id);
  const [from, setFrom] = useState('');
  const base = `/projects/${project.id}`;
  const mine = (references.data ?? []).filter((r) => r.target_type === 'world_entry' && r.target_id === entry.id);
  const describe = (type: string, id: string) => {
    if (type === 'character') return { label: characters.data?.find((c) => c.id === id)?.name, to: `${base}/characters?select=${id}` };
    if (type === 'scene') return { label: scenes.data?.find((c) => c.id === id)?.title, to: `${base}/plot?scene=${id}` };
    const chapter = chapters.data?.find((c) => c.id === id);
    return { label: chapter ? `Chapter ${chapter.number} ${chapter.title}` : undefined, to: `${base}/write/${id}` };
  };
  const add = useProjectMutation(project.id, () => {
    const [type, id] = from.split(':');
    return insertRow('entity_references', { project_id: project.id, source_type: type!, source_id: id!, target_type: 'world_entry', target_id: entry.id });
  });
  const remove = useProjectMutation(project.id, (id: string) => deleteRows('entity_references', { id }));

  const automatic = [
    ...(scenes.data ?? []).filter((s) => s.location_entry_id === entry.id).map((s) => ({ key: `loc${s.id}`, kind: 'Scene set here', label: s.title, to: `${base}/plot?scene=${s.id}` })),
    ...(maps.data ?? []).filter((m) => isMapDocument(m.document) && m.document.elements.some((el) => el.linkedEntryId === entry.id)).map((m) => ({ key: m.id, kind: 'Marked on map', label: m.title, to: `${base}/maps/${m.id}` })),
  ];

  return (
    <section>
      <h3 className="mb-1 text-xl">Referenced by</h3>
      {!mine.length && !automatic.length ? <p className="text-xs text-muted">Nothing refers to this entry yet.</p> : null}
      <ul className="m-0 list-none p-0">
        {automatic.map((item) => <li key={item.key} className="flex gap-2 border-b border-line py-1.5 text-sm"><span className="meta w-28 text-[9.5px]">{item.kind}</span><Link to={item.to}>{item.label}</Link></li>)}
        {mine.map((reference) => {
          const source = describe(reference.source_type, reference.source_id);
          return (
            <li key={reference.id} className="flex items-center gap-2 border-b border-line py-1 text-sm">
              <span className="meta w-28 text-[9.5px]">{reference.source_type}</span><Link className="flex-1" to={source.to}>{source.label ?? 'Record'}</Link>
              <button type="button" className="btn btn-quiet btn-sm btn-icon" aria-label={`Remove reference from ${source.label}`} onClick={() => remove.mutate(reference.id)}><X size={12} /></button>
            </li>
          );
        })}
      </ul>
      <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); add.mutate(undefined, { onSuccess: () => setFrom('') }); }}>
        <select className="field" aria-label="Add a reference from" value={from} onChange={(e) => setFrom(e.target.value)}>
          <option value="">Mark as referenced by…</option>
          <optgroup label="Characters">{characters.data?.map((c) => <option key={c.id} value={`character:${c.id}`}>{c.name}</option>)}</optgroup>
          <optgroup label="Scenes">{scenes.data?.map((c) => <option key={c.id} value={`scene:${c.id}`}>{c.title}</option>)}</optgroup>
          <optgroup label="Chapters">{chapters.data?.map((c) => <option key={c.id} value={`chapter:${c.id}`}>{c.number}. {c.title || 'Untitled'}</option>)}</optgroup>
        </select>
        <button type="submit" className="btn" disabled={!from}>Add</button>
      </form>
    </section>
  );
}

function EntryDetail({ entry, entries, categories, onDeleted }: { entry: Entry; entries: Entry[]; categories: Category[]; onDeleted: () => void }) {
  const project = useCurrentProject();
  const confirm = useConfirm();
  const [tag, setTag] = useState('');
  const save = useSaveRow('world_entries', project.id, entry.id);
  const form = useAutosaveRecord({
    name: entry.name, category_id: entry.category_id, status: entry.status, summary: entry.summary, description: entry.description,
    attributes: entry.attributes, tags: entry.tags, research_notes: entry.research_notes, citations: entry.citations,
  }, async (patch) => {
    if (patch.name !== undefined && !patch.name.trim()) delete patch.name;
    await save(patch);
  });
  const v = form.values;
  // Attributes are edited as ordered pairs so a half-typed name never loses its value.
  const [pairs, setPairs] = useState<[string, string][]>(() => Object.entries((entry.attributes ?? {}) as Record<string, unknown>).map(([k, val]) => [k, String(val)]));
  const setAttributes = (next: [string, string][]) => { setPairs(next); form.update({ attributes: Object.fromEntries(next.filter(([k]) => k.trim())) }); };
  const remove = useProjectMutation(project.id, () => deleteRows('world_entries', { id: entry.id }), 'Entry deleted.');
  const addTag = () => { const next = tag.trim().slice(0, 40); if (next && !v.tags.includes(next)) form.update({ tags: [...v.tags, next] }); setTag(''); };

  return (
    <article className="bookplate p-5 sm:p-8" aria-label={`Archive entry ${entry.name}`}>
      <div className="relative z-[1] space-y-5">
        <header className="border-b border-line-strong pb-4">
          <div className="flex items-center justify-between gap-2"><p className="eyebrow">Archive entry</p><SaveStatus phase={form.state.phase} savedAt={form.state.savedAt} onRetry={form.retry} /></div>
          <input aria-label="Entry title" className="w-full border-0 border-b border-transparent bg-transparent font-display text-4xl text-fg focus:border-brass focus:outline-none" value={v.name} maxLength={200} onChange={(e) => form.update({ name: e.target.value })} />
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <label><span className="label">Category</span><select className="field" value={v.category_id} onChange={(e) => form.update({ category_id: e.target.value })}>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
            <label><span className="label">Status (optional)</span><input className="field" placeholder="canon, draft, disputed…" value={v.status} maxLength={80} onChange={(e) => form.update({ status: e.target.value })} /></label>
          </div>
        </header>
        <label className="block"><span className="label">Summary</span><input className="field italic" value={v.summary} maxLength={2000} onChange={(e) => form.update({ summary: e.target.value })} /></label>
        <label className="block"><span className="label">Description</span><textarea className="field font-reading" rows={9} value={v.description} maxLength={100000} onChange={(e) => form.update({ description: e.target.value })} /></label>

        <fieldset className="space-y-1.5 border-0 p-0">
          <legend className="label">Attributes</legend>
          {pairs.map(([key, value], i) => (
            <div key={i} className="flex gap-2">
              <input className="field max-w-44" aria-label={`Attribute ${i + 1} name`} placeholder="e.g. Population" value={key} maxLength={80} onChange={(e) => setAttributes(pairs.map((p, n) => n === i ? [e.target.value, p[1]] : p))} />
              <input className="field" aria-label={`Attribute ${i + 1} value`} value={value} maxLength={4000} onChange={(e) => setAttributes(pairs.map((p, n) => n === i ? [p[0], e.target.value] : p))} />
              <button type="button" className="btn btn-icon" aria-label={`Remove attribute ${i + 1}`} onClick={() => setAttributes(pairs.filter((_, n) => n !== i))}><Trash2 size={13} /></button>
            </div>
          ))}
          <button type="button" className="btn btn-sm" onClick={() => setPairs([...pairs, ['', '']])}><Plus size={12} />Add attribute</button>
        </fieldset>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="label !mb-0 mr-1">Tags</span>
          {v.tags.map((t) => <button key={t} type="button" className="stamp" aria-label={`Remove tag ${t}`} onClick={() => form.update({ tags: v.tags.filter((x) => x !== t) })}>{t} ×</button>)}
          <input aria-label="Add tag" className="field !min-h-8 !w-32 text-xs" placeholder="Add tag" value={tag} onChange={(e) => setTag(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTag(); } }} onBlur={addTag} />
        </div>

        <ImagePicker projectId={project.id} bucket="world-art" target="world_entry" targetId={entry.id} assetId={entry.asset_id} label="Illustration" shape="wide" />

        <div className="grid gap-4 sm:grid-cols-2">
          <label><span className="label">Research notes</span><textarea className="field" rows={3} value={v.research_notes} maxLength={20000} onChange={(e) => form.update({ research_notes: e.target.value })} /></label>
          <label><span className="label">Citations and sources</span><textarea className="field" rows={3} placeholder="Titles, pages, links" value={v.citations} maxLength={20000} onChange={(e) => form.update({ citations: e.target.value })} /></label>
        </div>

        <hr className="rule" />
        <div className="grid gap-6 lg:grid-cols-2"><EntryLinks entry={entry} entries={entries} /><Backlinks entry={entry} /></div>

        <footer className="flex justify-end border-t border-line pt-4">
          <button type="button" className="btn btn-danger" onClick={async () => {
            if (await confirm({ title: `Delete “${entry.name}”?`, message: 'Links and references to it are removed. Scenes set here lose their location, and map markers lose their link.', danger: true, confirmLabel: 'Delete entry' })) remove.mutate(undefined, { onSuccess: onDeleted });
          }}><Trash2 size={13} />Delete entry</button>
        </footer>
      </div>
    </article>
  );
}

export function WorldPage() {
  const project = useCurrentProject();
  const [params, setParams] = useSearchParams();
  const aiEnabled = useAiEnabled();
  const categoriesQuery = useRows('world_categories', project.id);
  const entriesQuery = useRows('world_entries', project.id);
  const [category, setCategory] = useState('');
  const [search, setSearch] = useState('');
  const [tag, setTag] = useState('');
  const [newCategory, setNewCategory] = useState('');
  const [asking, setAsking] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  const categories = categoriesQuery.data ?? [];
  const entries = useMemo(() => entriesQuery.data ?? [], [entriesQuery.data]);
  const selected = entries.find((e) => e.id === params.get('entry'));
  const open = (id: string) => setParams({ entry: id });

  const shown = entries
    .filter((e) => !category || category === RECENT || e.category_id === category)
    .filter((e) => !tag || e.tags.includes(tag))
    .filter((e) => `${e.name} ${e.summary} ${e.description} ${e.tags.join(' ')}`.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => category === RECENT ? b.updated_at.localeCompare(a.updated_at) : a.name.localeCompare(b.name))
    .slice(0, category === RECENT ? 15 : undefined);
  const tags = [...new Set(entries.flatMap((e) => e.tags))].sort();

  const create = useProjectMutation(project.id, (values: { name: string; categoryId: string; summary?: string; description?: string; status?: string }) =>
    insertRow('world_entries', { project_id: project.id, name: values.name, category_id: values.categoryId, summary: values.summary, description: values.description, status: values.status }));
  const addCategory = useProjectMutation(project.id, async (name: string) => {
    const taken = new Set(categories.map((c) => c.slug));
    const stem = slugify(name) || 'category';
    let slug = stem;
    for (let i = 2; taken.has(slug); i += 1) slug = `${stem}-${i}`;
    return insertRow('world_categories', { project_id: project.id, name: name.slice(0, 80), slug, sort_order: categories.length + 1 });
  });

  const current = categories.find((c) => c.id === category);
  const defaultCategory = current?.id ?? categories[0]?.id;
  const add = () => { if (defaultCategory) create.mutate({ name: 'Untitled entry', categoryId: defaultCategory }, { onSuccess: (row) => open(row.id) }); };
  const options: ContextOption[] = entries.map((e) => ({ type: 'world_entry', id: e.id, name: e.name }));

  if (categoriesQuery.isPending || entriesQuery.isPending) return <Loading label="Unlocking the archive" />;
  const failed = categoriesQuery.error ?? entriesQuery.error;
  if (failed) return <ErrorState error={failed} onRetry={() => { void categoriesQuery.refetch(); void entriesQuery.refetch(); }} />;

  const indexButton = (id: string, label: string, count?: number) => (
    <button key={id || 'all'} type="button" className="index-row shrink-0 !py-1.5 text-[13px]" aria-current={category === id} onClick={() => setCategory(id)}>
      <span className="flex-1 whitespace-nowrap font-display text-lg">{label}</span>{count === undefined ? null : <span className="meta text-[10px]">{count}</span>}
    </button>
  );

  return (
    <div className="page-enter">
      <PageHeader eyebrow="Reference library" title="World Archive" description="Places, customs, systems and histories, cross-referenced." actions={<>
        {aiEnabled ? <button type="button" className="btn" onClick={() => setAsking(true)}><Sparkles size={13} />Suggest ideas</button> : null}
        <button type="button" className="btn" onClick={() => setExportOpen(true)}><Download size={13} />Export</button>
        <button type="button" className="btn btn-primary" onClick={add} disabled={!defaultCategory || create.isPending}><Plus size={14} />New entry</button>
      </>} />
      <div className="grid gap-6 lg:grid-cols-[200px_260px_minmax(0,1fr)]">
        <nav aria-label="Archive categories" className="lg:sticky lg:top-20 lg:self-start">
          <p className="meta mb-1 text-[10px]">Index</p>
          <div className="flex gap-1 overflow-x-auto lg:flex-col lg:gap-0">
            {indexButton('', 'All entries', entries.length)}
            {indexButton(RECENT, 'Recently edited')}
            {categories.map((c) => indexButton(c.id, c.name, entries.filter((e) => e.category_id === c.id).length))}
          </div>
          <form className="mt-3 flex gap-1" onSubmit={(e) => { e.preventDefault(); if (newCategory.trim()) { addCategory.mutate(newCategory.trim(), { onSuccess: (row) => setCategory(row.id) }); setNewCategory(''); } }}>
            <input className="field !min-h-8 text-xs" aria-label="New category" placeholder="New category" value={newCategory} maxLength={80} onChange={(e) => setNewCategory(e.target.value)} />
            <button type="submit" className="btn btn-sm btn-icon" aria-label="Add category"><Plus size={12} /></button>
          </form>
        </nav>

        <section aria-label="Entries" className="min-w-0 lg:border-l lg:border-line lg:pl-4">
          <label className="relative block"><span className="sr-only">Search the archive</span><Search size={13} className="absolute left-3 top-3 text-muted" aria-hidden="true" /><input className="field pl-9" placeholder="Search the archive" value={search} onChange={(e) => setSearch(e.target.value)} /></label>
          {tags.length ? <select className="field mt-2 !min-h-8 text-xs" aria-label="Filter by tag" value={tag} onChange={(e) => setTag(e.target.value)}><option value="">Any tag</option>{tags.map((t) => <option key={t}>{t}</option>)}</select> : null}
          <ul className="m-0 mt-2 max-h-72 list-none overflow-y-auto p-0 lg:max-h-[calc(100vh-15rem)]">
            {shown.map((entry) => (
              <li key={entry.id}>
                <button type="button" className="index-row flex-col !items-start !gap-0" aria-current={entry.id === selected?.id} onClick={() => open(entry.id)}>
                  <span className="font-display text-lg leading-tight">{entry.name}</span>
                  <span className="meta text-[9.5px]">{categories.find((c) => c.id === entry.category_id)?.name} · {formatAgo(entry.updated_at)}</span>
                </button>
              </li>
            ))}
          </ul>
          {!shown.length && entries.length ? <p className="mt-3 text-sm text-muted">Nothing filed here matches.</p> : null}
        </section>

        <div className="min-w-0">
          {selected ? <EntryDetail key={selected.id} entry={selected} entries={entries} categories={categories} onDeleted={() => setParams({})} />
            : entries.length === 0 ? <EmptyState title="An archive awaiting its first paper" action={defaultCategory ? <button type="button" className="btn btn-primary" onClick={add}>File an entry</button> : undefined}>{defaultCategory ? 'Record only what your story needs.' : 'Create a category to begin.'}</EmptyState>
              : <EmptyState title="Choose an entry">Select a paper from the index to read it.</EmptyState>}
        </div>
      </div>
      <AiDialog feature="worldbuilding" projectId={project.id} open={asking} onOpenChange={setAsking} options={options} preselected={selected ? [selected.id] : []}>
        {(result) => (
          <div className="space-y-2">
            {result.output.suggestions.map((item, i) => {
              const match = categories.find((c) => c.name.toLowerCase() === item.category.toLowerCase())?.id ?? defaultCategory;
              return (
                <Suggestion key={i} meta={item.category} title={item.title}
                  body={[item.summary, item.details, item.assumptions.length ? `Assumes: ${item.assumptions.join('; ')}` : ''].filter(Boolean).join('\n\n')}
                  actions={<>
                    <button type="button" className="btn btn-sm" disabled={!match || create.isPending} onClick={() => create.mutate(
                      { name: item.title.slice(0, 200), categoryId: match!, summary: item.summary, description: [item.details, ...item.assumptions.map((a) => `Assumption: ${a}`)].filter(Boolean).join('\n'), status: 'AI draft' },
                      { onSuccess: () => toast.success('Saved as a draft entry.') })}>Save as draft entry</button>
                    <CopyButton text={`${item.title}\n${item.summary}\n${item.details}`} />
                  </>} />
              );
            })}
          </div>
        )}
      </AiDialog>
      <StoryBibleDialog open={exportOpen} onOpenChange={setExportOpen} />
    </div>
  );
}
