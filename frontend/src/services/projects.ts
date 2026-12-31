import { useQuery } from '@tanstack/react-query';
import type { Database, Tables, TablesInsert, TablesUpdate } from '../types/database';
import { supabase } from './supabase';
import { unwrap } from './errors';
import { attachAsset, copyAsset, removeProjectFiles, type CopyInstruction } from './assets';

export type Project = Tables<'projects'>;
export type ProjectSummary = Database['public']['Views']['project_summaries']['Row'];

export const GENRES = ['Fantasy', 'Science Fiction', 'Mystery', 'Thriller', 'Romance', 'Historical Fiction', 'Horror',
  'Literary Fiction', 'Young Adult', 'Adventure', 'Other'] as const;
export const PROJECT_STATUSES = ['planning', 'drafting', 'revising', 'complete', 'archived'] as const;

export type ProjectSettings = {
  customFields?: { label: string; value: string }[];
  sceneStatuses?: string[];
  structureGuide?: { id: string; title: string; note: string; done: boolean }[];
};
export const projectSettings = (project: Project): ProjectSettings => (project.settings ?? {}) as ProjectSettings;

export const projectsKey = ['projects'] as const;
export const projectKey = (id: string) => ['project', id] as const;

export async function listProjects(): Promise<Project[]> {
  return unwrap(await supabase.from('projects').select('*').order('updated_at', { ascending: false }));
}

export const useProjects = () => useQuery({ queryKey: projectsKey, queryFn: listProjects });
export const useProject = (id: string) => useQuery({
  queryKey: projectKey(id),
  queryFn: async () => unwrap(await supabase.from('projects').select('*').eq('id', id).maybeSingle()) as Project | null,
});

export const useSummaries = () => useQuery({
  queryKey: ['summaries'],
  queryFn: async () => new Map(unwrap(await supabase.from('project_summaries').select('*')).map((s) => [s.project_id, s])),
});

export async function createProject(values: TablesInsert<'projects'>): Promise<Project> {
  return unwrap(await supabase.from('projects').insert(values).select('*').single());
}

export async function updateProject(id: string, patch: TablesUpdate<'projects'>): Promise<Project> {
  return unwrap(await supabase.from('projects').update(patch).eq('id', id).select('*').single());
}

export async function deleteProject(userId: string, id: string): Promise<void> {
  await removeProjectFiles(userId, id);
  unwrap(await supabase.from('projects').delete().eq('id', id));
}

/** Copies rows in one database transaction, then copies the stored images. */
export async function duplicateProject(userId: string, id: string): Promise<{ projectId: string; missedImages: number }> {
  const result = unwrap(await supabase.rpc('duplicate_project', { p_project_id: id })) as unknown as { project_id: string; assets: CopyInstruction[] };
  let missedImages = 0;
  for (const instruction of result.assets) {
    try {
      const asset = await copyAsset(userId, result.project_id, instruction);
      await attachAsset(instruction.target, instruction.target_id, asset.id);
    } catch {
      missedImages += 1;
    }
  }
  return { projectId: result.project_id, missedImages };
}

export async function listSeries() {
  return unwrap(await supabase.from('series').select('*').order('name'));
}
export const useSeries = () => useQuery({ queryKey: ['series'], queryFn: listSeries });

export async function createSeries(name: string) {
  return unwrap(await supabase.from('series').insert({ name }).select('*').single());
}

export async function listActivity(projectId: string) {
  return unwrap(await supabase.from('activity_events').select('*').eq('project_id', projectId).order('created_at', { ascending: false }).limit(20));
}
export const useActivity = (projectId: string) => useQuery({ queryKey: ['activity', projectId], queryFn: () => listActivity(projectId) });

export async function logExport(projectId: string, format: string) {
  await supabase.rpc('log_export', { p_project_id: projectId, p_format: format });
}
