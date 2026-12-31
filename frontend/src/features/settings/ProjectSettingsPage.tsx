import { useEffect, useState } from 'react';
import { useForm, useFieldArray } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { z } from 'zod';
import { useCurrentProject } from '../../app/projectContext';
import { Field, PageHeader } from '../../components/ui';
import { useConfirm } from '../../components/ui/confirm';
import { ImagePicker } from '../../components/ImagePicker';
import {
  createSeries, deleteProject, GENRES, logExport, PROJECT_STATUSES, projectKey, projectSettings, projectsKey, updateProject, useSeries,
} from '../../services/projects';
import { deleteRows, insertRow, updateRow, useProjectMutation, useRows } from '../../services/rows';
import { collectProject, jsonBlob } from '../../services/exportData';
import { friendlyError } from '../../services/errors';
import { downloadBlob, slugify } from '../../lib/format';
import { useUser } from '../auth/AuthProvider';
import { ExportDialog } from '../manuscript/ExportDialog';
import { StoryBibleDialog } from '../export/StoryBibleDialog';
import { DEFAULT_CATEGORIES, DEFAULT_SCENE_STATUSES } from './constants';

const categorySlug = (name: string) => slugify(name.replace('&', ' ')) || 'category';

const schema = z.object({
  title: z.string().trim().min(1, 'A title is required.').max(200),
  genre: z.string(),
  status: z.enum(PROJECT_STATUSES),
  synopsis: z.string().max(5000),
  target: z.string().regex(/^\d{1,7}$/, 'Enter a whole number of words.'),
  seriesId: z.string(),
  statuses: z.string().max(400),
  customFields: z.array(z.object({ label: z.string().max(80), value: z.string().max(2000) })),
});

function DetailsForm() {
  const project = useCurrentProject();
  const series = useSeries();
  const client = useQueryClient();
  const settings = projectSettings(project);
  const [newSeries, setNewSeries] = useState('');
  const { register, control, handleSubmit, reset, setValue, formState: { errors, isSubmitting, isDirty } } = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      title: project.title, genre: project.genre, status: project.status as (typeof PROJECT_STATUSES)[number], synopsis: project.synopsis,
      target: String(project.target_word_count), seriesId: project.series_id ?? '',
      statuses: (settings.sceneStatuses ?? DEFAULT_SCENE_STATUSES).join(', '), customFields: settings.customFields ?? [],
    },
  });
  const fields = useFieldArray({ control, name: 'customFields' });

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (isDirty) event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [isDirty]);

  const save = handleSubmit(async (values) => {
    try {
      const statuses = [...new Set(values.statuses.split(',').map((s) => s.trim().slice(0, 40)).filter(Boolean))];
      const updated = await updateProject(project.id, {
        title: values.title, genre: values.genre, status: values.status, synopsis: values.synopsis,
        target_word_count: Number(values.target), series_id: values.seriesId || null,
        settings: { ...settings, sceneStatuses: statuses.length ? statuses : DEFAULT_SCENE_STATUSES, customFields: values.customFields.filter((f) => f.label.trim()) },
      });
      client.setQueryData(projectKey(project.id), updated);
      await client.invalidateQueries({ queryKey: projectsKey });
      reset(values);
      toast.success('Project details saved.');
    } catch (error) {
      toast.error(friendlyError(error).message);
    }
  });

  const addSeries = async () => {
    if (!newSeries.trim()) return;
    try {
      const created = await createSeries(newSeries.trim());
      await client.invalidateQueries({ queryKey: ['series'] });
      setValue('seriesId', created.id, { shouldDirty: true });
      setNewSeries('');
    } catch (error) {
      toast.error(friendlyError(error).message);
    }
  };

  return (
    <form onSubmit={save} className="space-y-4" noValidate>
      <Field label="Title" error={errors.title?.message}><input className="field" {...register('title')} /></Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Genre"><select className="field" {...register('genre')}>{[...new Set([project.genre, ...GENRES])].map((g) => <option key={g}>{g}</option>)}</select></Field>
        <Field label="Status"><select className="field capitalize" {...register('status')}>{PROJECT_STATUSES.map((s) => <option key={s}>{s}</option>)}</select></Field>
        <Field label="Target words" error={errors.target?.message}><input className="field" inputMode="numeric" {...register('target')} /></Field>
      </div>
      <Field label="Synopsis" error={errors.synopsis?.message}><textarea className="field" rows={5} {...register('synopsis')} /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Series"><select className="field" {...register('seriesId')}><option value="">Not part of a series</option>{series.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
        <div>
          <label className="label" htmlFor="new-series">New series</label>
          <div className="flex gap-2"><input id="new-series" className="field" value={newSeries} onChange={(e) => setNewSeries(e.target.value)} /><button type="button" className="btn" onClick={addSeries}>Add</button></div>
        </div>
      </div>
      <Field label="Scene statuses" hint="Separate with commas."><input className="field" {...register('statuses')} /></Field>
      <fieldset className="border-0 p-0">
        <legend className="label">Custom fields</legend>
        <div className="space-y-2">
          {fields.fields.map((field, index) => (
            <div key={field.id} className="flex gap-2">
              <input className="field max-w-48" aria-label={`Field ${index + 1} name`} placeholder="Name" {...register(`customFields.${index}.label`)} />
              <input className="field" aria-label={`Field ${index + 1} value`} placeholder="Value" {...register(`customFields.${index}.value`)} />
              <button type="button" className="btn btn-icon" aria-label={`Remove field ${index + 1}`} onClick={() => fields.remove(index)}><Trash2 size={14} /></button>
            </div>
          ))}
          <button type="button" className="btn btn-sm" onClick={() => fields.append({ label: '', value: '' })}><Plus size={13} />Add field</button>
        </div>
      </fieldset>
      <button type="submit" className="btn btn-primary" disabled={isSubmitting || !isDirty}>{isSubmitting ? 'Saving…' : 'Save details'}</button>
    </form>
  );
}

function Categories() {
  const project = useCurrentProject();
  const categories = useRows('world_categories', project.id);
  const entries = useRows('world_entries', project.id);
  const confirm = useConfirm();
  const [name, setName] = useState('');
  const add = useProjectMutation(project.id, async (label: string) => {
    const existing = new Set(categories.data?.map((c) => c.slug));
    let slug = categorySlug(label);
    for (let i = 2; existing.has(slug); i += 1) slug = `${categorySlug(label)}-${i}`;
    await insertRow('world_categories', { project_id: project.id, name: label.slice(0, 80), slug, sort_order: (categories.data?.length ?? 0) + 1 });
  });
  const rename = useProjectMutation(project.id, (args: { id: string; name: string }) => updateRow('world_categories', args.id, { name: args.name }));
  const remove = useProjectMutation(project.id, (id: string) => deleteRows('world_categories', { id }));
  const present = new Set(categories.data?.map((c) => c.slug));
  const missing = DEFAULT_CATEGORIES.filter((c) => !present.has(categorySlug(c)));

  return (
    <div>
      <ul className="m-0 list-none p-0">
        {categories.data?.map((category) => {
          const used = entries.data?.filter((e) => e.category_id === category.id).length ?? 0;
          return (
            <li key={category.id} className="flex items-center gap-2 border-b border-line py-1.5">
              <input className="field" aria-label={`Category name ${category.name}`} defaultValue={category.name} maxLength={80}
                onBlur={(e) => { const next = e.target.value.trim(); if (next && next !== category.name) rename.mutate({ id: category.id, name: next }); else e.target.value = category.name; }} />
              <span className="meta w-24 shrink-0 text-right text-[10px]">{used} entries</span>
              <button type="button" className="btn btn-sm btn-icon" aria-label={`Delete category ${category.name}`} disabled={used > 0} title={used > 0 ? 'Move or delete its entries first' : undefined}
                onClick={async () => { if (await confirm({ title: `Delete “${category.name}”?`, message: 'The category is empty and will be removed.', danger: true, confirmLabel: 'Delete' })) remove.mutate(category.id); }}>
                <Trash2 size={13} />
              </button>
            </li>
          );
        })}
      </ul>
      <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) { add.mutate(name.trim()); setName(''); } }}>
        <input className="field" aria-label="New category name" placeholder="New category" value={name} onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="btn">Add</button>
      </form>
      {missing.length ? <div className="mt-3 flex flex-wrap gap-1.5"><span className="meta self-center text-[10px]">Add a standard category:</span>{missing.map((c) => <button key={c} type="button" className="btn btn-sm" onClick={() => add.mutate(c)}>{c}</button>)}</div> : null}
    </div>
  );
}

const Section = ({ title, description, children }: { title: string; description: string; children: React.ReactNode }) => (
  <section className="grid gap-4 border-b border-line py-8 lg:grid-cols-[260px_1fr]">
    <div><h2 className="section-title">{title}</h2><p className="mt-1 text-sm text-muted">{description}</p></div>
    <div className="max-w-2xl min-w-0">{children}</div>
  </section>
);

export function ProjectSettingsPage() {
  const project = useCurrentProject();
  const user = useUser();
  const client = useQueryClient();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const [exporting, setExporting] = useState(false);
  const [bible, setBible] = useState(false);
  const [busy, setBusy] = useState(false);

  const exportData = async () => {
    setBusy(true);
    try {
      downloadBlob(jsonBlob(await collectProject(project.id)), `${slugify(project.title) || 'project'}-data.json`);
      await logExport(project.id, 'json');
    } catch (error) {
      toast.error(friendlyError(error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    const ok = await confirm({
      title: `Delete “${project.title}”?`,
      message: 'Its manuscript, versions, characters, plot, world, maps and images are removed permanently. Export first if you may want them.',
      confirmLabel: 'Delete permanently', danger: true, typeToConfirm: project.title,
    });
    if (!ok) return;
    try {
      await deleteProject(user.id, project.id);
      navigate('/library', { replace: true });
      await client.invalidateQueries({ queryKey: projectsKey });
      toast.success('Project deleted.');
    } catch (error) {
      toast.error(friendlyError(error).message);
    }
  };

  return (
    <div className="page-enter">
      <PageHeader eyebrow="Administration" title="Project settings" description="The particulars of this volume." />
      <Section title="Details" description="Title, synopsis, goals and series."><DetailsForm key={project.id} /></Section>
      <Section title="Cover" description="Shown on your library shelf. Without one, a typographic cover is used."><ImagePicker projectId={project.id} bucket="project-covers" target="cover" targetId={project.id} assetId={project.cover_asset_id} label="Cover image" /></Section>
      <Section title="Archive categories" description="How the world archive is indexed. Nothing here is compulsory."><Categories /></Section>
      <Section title="Export" description="Take your work with you at any time.">
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn" onClick={() => setExporting(true)}>Export manuscript</button>
          <button type="button" className="btn" onClick={() => setBible(true)}>Export story bible</button>
          <button type="button" className="btn" disabled={busy} onClick={exportData}>{busy ? 'Gathering…' : 'Export all project data (JSON)'}</button>
        </div>
        <p className="hint">The data export lists stored images but does not embed the image files.</p>
      </Section>
      <Section title="Delete project" description="This cannot be undone."><button type="button" className="btn btn-danger" onClick={remove}>Delete this project</button></Section>
      <ExportDialog open={exporting} onOpenChange={setExporting} />
      <StoryBibleDialog open={bible} onOpenChange={setBible} />
    </div>
  );
}
