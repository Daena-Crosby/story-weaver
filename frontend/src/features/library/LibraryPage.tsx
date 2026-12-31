import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router';
import { Plus, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import { z } from 'zod';
import { EmptyState, ErrorState, Field, Loading, Menu, Modal } from '../../components/ui';
import { useConfirm } from '../../components/ui/confirm';
import { ReminderBanner } from '../../components/ReminderBanner';
import { useAssetUrl } from '../../services/assets';
import { useProfile, preferencesOf } from '../../services/profile';
import {
  createProject, deleteProject, duplicateProject, GENRES, PROJECT_STATUSES, projectsKey, updateProject, useProjects, useSeries, useSummaries,
  type Project, type ProjectSummary,
} from '../../services/projects';
import { friendlyError } from '../../services/errors';
import { downloadBlob, formatDate, formatNumber, percent } from '../../lib/format';
import { searchWorkspace } from '../search/SearchDialog';
import { useUser } from '../auth/AuthProvider';
import { importLegacyBooks, legacyBackup, readLegacyBooks } from './legacyImport';

const projectSchema = z.object({
  title: z.string().trim().min(1, 'Give the project a title.').max(200),
  genre: z.string(),
  synopsis: z.string().max(5000),
  target: z.string().regex(/^\d{1,7}$/, 'Enter a whole number of words.'),
});

function NewProjectDialog({ open, onOpenChange, defaultGenre }: { open: boolean; onOpenChange: (v: boolean) => void; defaultGenre: string }) {
  const navigate = useNavigate();
  const client = useQueryClient();
  const [problem, setProblem] = useState<string>();
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(projectSchema), values: { title: '', genre: defaultGenre, synopsis: '', target: '80000' },
  });
  const submit = handleSubmit(async (values) => {
    setProblem(undefined);
    try {
      const project = await createProject({ title: values.title, genre: values.genre, synopsis: values.synopsis, target_word_count: Number(values.target) });
      await client.invalidateQueries({ queryKey: projectsKey });
      reset();
      onOpenChange(false);
      navigate(`/projects/${project.id}/overview`);
    } catch (error) {
      setProblem(friendlyError(error).message);
    }
  });
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Begin a new project" description="A title is enough to start.">
      <form className="space-y-4" onSubmit={submit} noValidate>
        <Field label="Title" error={errors.title?.message}><input className="field" autoFocus {...register('title')} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Genre"><select className="field" {...register('genre')}>{GENRES.map((g) => <option key={g}>{g}</option>)}</select></Field>
          <Field label="Target words" error={errors.target?.message}><input className="field" inputMode="numeric" {...register('target')} /></Field>
        </div>
        <Field label="Synopsis" error={errors.synopsis?.message}><textarea className="field" {...register('synopsis')} /></Field>
        {problem ? <p className="error-text" role="alert">{problem}</p> : null}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={() => onOpenChange(false)}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={isSubmitting}>Create project</button>
        </div>
      </form>
    </Modal>
  );
}

const CLOTH: Record<string, string> = {
  Fantasy: '#3a4636', 'Science Fiction': '#2c3a44', Mystery: '#2f2a3a', Thriller: '#3b2a26', Romance: '#5a333c',
  'Historical Fiction': '#4a3a24', Horror: '#2a1f22', 'Literary Fiction': '#35302a', 'Young Adult': '#2f4444', Adventure: '#46391f',
};

function Cover({ project }: { project: Project }) {
  const url = useAssetUrl(project.cover_asset_id);
  if (url.data) return <img src={url.data} alt="" className="h-full w-full object-cover" />;
  return (
    <div className="flex h-full w-full flex-col items-center justify-between p-4 text-center text-parchment" style={{ background: `linear-gradient(90deg, rgb(0 0 0/.35), transparent 9%, rgb(255 255 255/.06) 11%, transparent 14%), ${CLOTH[project.genre] ?? '#33302a'}` }}>
      <span className="h-px w-3/4 bg-brass" />
      <span className="font-display text-2xl font-semibold leading-tight break-words">{project.title}</span>
      <span className="text-[9px] uppercase tracking-[0.3em] text-brass">{project.genre}</span>
    </div>
  );
}

function BookEntry({ project, summary, matches, onAction }: {
  project: Project; summary?: ProjectSummary; matches?: string[]; onAction: (action: 'duplicate' | 'archive' | 'delete', project: Project) => void;
}) {
  const navigate = useNavigate();
  const words = summary?.word_count ?? 0;
  const progress = percent(words, project.target_word_count);
  const open = `/projects/${project.id}/overview`;
  return (
    <article className="group flex gap-4 border-b border-line pb-6" aria-label={project.title}>
      <Link to={open} tabIndex={-1} aria-hidden="true" className="block h-48 w-32 shrink-0 overflow-hidden border border-line-strong shadow-lg transition-transform duration-200 group-hover:-translate-y-1 group-focus-within:-translate-y-1">
        <Cover project={project} />
      </Link>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-start justify-between gap-2">
          <p className="meta text-[10px]">{project.genre} · <span className="capitalize">{project.status}</span></p>
          <Menu label={`Actions for ${project.title}`} items={[
            { label: 'Open', onSelect: () => navigate(open) },
            { label: 'Edit details', onSelect: () => navigate(`/projects/${project.id}/settings`) },
            { label: 'Duplicate', onSelect: () => onAction('duplicate', project) },
            { label: project.status === 'archived' ? 'Restore from archive' : 'Archive', onSelect: () => onAction('archive', project) },
            { label: 'Delete permanently', danger: true, onSelect: () => onAction('delete', project) },
          ]} />
        </div>
        <h2 className="text-[26px]"><Link to={open} className="no-underline hover:text-accent">{project.title}</Link></h2>
        <p className="mt-1 line-clamp-2 text-sm italic text-muted">{project.synopsis || 'No synopsis yet.'}</p>
        {matches?.length ? <p className="mt-1 truncate text-xs text-accent">Matches: {matches.join(', ')}</p> : null}
        <div className="mt-auto">
          <div className="h-px bg-line" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label="Progress toward word target"><div className="h-0.5 -translate-y-px bg-brass" style={{ width: `${progress}%` }} /></div>
          <p className="meta mt-2 flex justify-between gap-2 text-[10px]"><span>{formatNumber(words)} words · {progress}%</span><span>{formatDate(project.updated_at)}</span></p>
        </div>
      </div>
    </article>
  );
}

function LegacyBanner({ onDone }: { onDone: () => void }) {
  const [books, setBooks] = useState(readLegacyBooks);
  const [busy, setBusy] = useState(false);
  if (!books.length) return null;
  const run = async () => {
    setBusy(true);
    const result = await importLegacyBooks();
    if (result.imported) toast.success(`Imported ${result.imported} project${result.imported === 1 ? '' : 's'}.`);
    if (result.failed.length) toast.error(`Could not import: ${result.failed.join(', ')}. The original data is untouched.`);
    setBooks(readLegacyBooks());
    setBusy(false);
    onDone();
  };
  return (
    <aside className="mb-6 flex flex-wrap items-center gap-3 border border-line-strong p-4 text-sm">
      <p className="m-0 flex-1">This browser holds {books.length} project{books.length === 1 ? '' : 's'} from the earlier version of Story Weavers. Import {books.length === 1 ? 'it' : 'them'} into your account? The original copy is kept.</p>
      <button type="button" className="btn btn-sm" onClick={() => downloadBlob(legacyBackup(), 'story-weavers-v1-backup.json')}>Download backup</button>
      <button type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={run}>{busy ? 'Importing…' : 'Import'}</button>
    </aside>
  );
}

type Sort = 'updated' | 'created' | 'title' | 'progress';

export function LibraryPage() {
  const user = useUser();
  const profile = useProfile(user.id);
  const projects = useProjects();
  const summaries = useSummaries();
  const series = useSeries();
  const client = useQueryClient();
  const confirm = useConfirm();
  const [creating, setCreating] = useState(false);
  const [text, setText] = useState('');
  const [genre, setGenre] = useState('');
  const [status, setStatus] = useState('');
  const [seriesId, setSeriesId] = useState('');
  const [sort, setSort] = useState<Sort>('updated');

  const query = text.trim();
  const related = useQuery({ queryKey: ['library-search', query], enabled: query.length > 1, queryFn: () => searchWorkspace(query) });
  const matches = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const result of related.data ?? []) {
      if (result.entity_type !== 'project') map.set(result.project_id, [...(map.get(result.project_id) ?? []), result.title || 'Untitled'].slice(0, 3));
    }
    return map;
  }, [related.data]);

  const shown = useMemo(() => {
    const needle = query.toLowerCase();
    const progress = (p: Project) => percent(summaries.data?.get(p.id)?.word_count ?? 0, p.target_word_count);
    return (projects.data ?? [])
      .filter((p) => !needle || `${p.title} ${p.synopsis} ${p.genre}`.toLowerCase().includes(needle) || matches.has(p.id))
      .filter((p) => (!genre || p.genre === genre) && (!seriesId || p.series_id === seriesId) && (status ? p.status === status : p.status !== 'archived'))
      .sort((a, b) => sort === 'title' ? a.title.localeCompare(b.title)
        : sort === 'progress' ? progress(b) - progress(a)
          : (sort === 'created' ? b.created_at.localeCompare(a.created_at) : b.updated_at.localeCompare(a.updated_at)));
  }, [projects.data, summaries.data, query, matches, genre, status, seriesId, sort]);

  if (projects.isPending) return <Loading label="Fetching your catalogue" />;
  if (projects.error) return <ErrorState error={projects.error} onRetry={() => void projects.refetch()} />;

  const all = projects.data;
  const totalWords = [...(summaries.data?.values() ?? [])].reduce((sum, s) => sum + (s.word_count ?? 0), 0);
  const name = profile.data?.display_name;
  const chips = [
    genre && { label: genre, clear: () => setGenre('') },
    status && { label: status, clear: () => setStatus('') },
    seriesId && { label: series.data?.find((s) => s.id === seriesId)?.name ?? 'Series', clear: () => setSeriesId('') },
    query && { label: `“${query}”`, clear: () => setText('') },
  ].filter(Boolean) as { label: string; clear: () => void }[];

  const refresh = () => Promise.all([client.invalidateQueries({ queryKey: projectsKey }), client.invalidateQueries({ queryKey: ['summaries'] })]);

  const act = async (action: 'duplicate' | 'archive' | 'delete', project: Project) => {
    try {
      if (action === 'duplicate') {
        const result = await duplicateProject(user.id, project.id);
        toast.success(result.missedImages ? `Duplicated. ${result.missedImages} image(s) could not be copied.` : 'Project duplicated.');
      } else if (action === 'archive') {
        await updateProject(project.id, { status: project.status === 'archived' ? 'drafting' : 'archived' });
        toast.success(project.status === 'archived' ? 'Restored to your library.' : 'Moved to the archive.');
      } else {
        const ok = await confirm({
          title: `Delete “${project.title}”?`,
          message: 'This permanently removes its manuscript, versions, characters, plot, world, maps and images. It cannot be undone.',
          confirmLabel: 'Delete permanently', danger: true, typeToConfirm: project.title,
        });
        if (!ok) return;
        await deleteProject(user.id, project.id);
        toast.success('Project deleted.');
      }
      await refresh();
    } catch (error) {
      toast.error(friendlyError(error).message);
    }
  };

  return (
    <div className="page-enter">
      <ReminderBanner />
      <header className="mb-8 grid items-end gap-6 border-b border-line-strong pb-6 md:grid-cols-[1fr_auto]">
        <div>
          <p className="eyebrow">{name ? `The private library of ${name}` : 'Your private library'}</p>
          <h1 className="mt-1 text-5xl">The Catalogue</h1>
        </div>
        <div className="flex flex-wrap items-center gap-8">
          <dl className="flex gap-8">
            <div><dt className="meta text-[10px]">Projects</dt><dd className="m-0 font-display text-3xl">{all.length}</dd></div>
            <div><dt className="meta text-[10px]">Words written</dt><dd className="m-0 font-display text-3xl" data-testid="total-words">{formatNumber(totalWords)}</dd></div>
          </dl>
          {all.length ? <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={15} />New project</button> : null}
        </div>
      </header>

      <LegacyBanner onDone={() => void refresh()} />

      {all.length === 0 ? (
        <EmptyState title="The shelves await" action={<button type="button" className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={15} />Begin a project</button>}>
          Your first volume needs only a title. Everything else can come later.
        </EmptyState>
      ) : (
        <>
          <div role="search" className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_160px_140px_150px_150px]">
            <label className="relative sm:col-span-2 lg:col-span-1">
              <span className="sr-only">Search your library</span>
              <Search size={14} className="absolute left-3 top-3 text-muted" aria-hidden="true" />
              <input className="field pl-9" placeholder="Search titles, synopses and contents" value={text} onChange={(e) => setText(e.target.value)} />
            </label>
            <select className="field" aria-label="Filter by genre" value={genre} onChange={(e) => setGenre(e.target.value)}><option value="">All genres</option>{[...new Set(all.map((p) => p.genre))].sort().map((g) => <option key={g}>{g}</option>)}</select>
            <select className="field capitalize" aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Active</option>{PROJECT_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}</select>
            <select className="field" aria-label="Filter by series" value={seriesId} onChange={(e) => setSeriesId(e.target.value)}><option value="">All series</option>{series.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
            <select className="field" aria-label="Sort projects" value={sort} onChange={(e) => setSort(e.target.value as Sort)}><option value="updated">Last updated</option><option value="created">Date created</option><option value="title">Title</option><option value="progress">Progress</option></select>
          </div>
          <div className="mb-5 flex min-h-7 flex-wrap items-center gap-2">
            {chips.map((chip) => <button key={chip.label} type="button" className="btn btn-sm capitalize" data-active="true" onClick={chip.clear} aria-label={`Remove filter ${chip.label}`}>{chip.label}<X size={12} /></button>)}
            <span className="meta text-[10px]" role="status">{shown.length} shown</span>
          </div>
          {shown.length ? (
            <div className="grid gap-x-10 gap-y-6 md:grid-cols-2 2xl:grid-cols-3">
              {shown.map((project) => <BookEntry key={project.id} project={project} summary={summaries.data?.get(project.id)} matches={matches.get(project.id)} onAction={act} />)}
            </div>
          ) : <EmptyState title="Nothing on this shelf">No project matches these filters.</EmptyState>}
        </>
      )}
      <NewProjectDialog open={creating} onOpenChange={setCreating} defaultGenre={preferencesOf(profile.data).genres[0] ?? 'Fantasy'} />
    </div>
  );
}
