import { supabase } from './supabase';
import { unwrap } from './errors';
import { listRows, type ProjectTable } from './rows';

const TABLES: ProjectTable[] = ['chapters', 'characters', 'character_relationships', 'character_arc_milestones', 'scenes', 'scene_characters',
  'plot_points', 'plot_point_scenes', 'world_categories', 'world_entries', 'world_entry_links', 'entity_references', 'maps'];

/** Everything belonging to a project, as portable JSON. Stored image files are listed, not embedded. */
export async function collectProject(projectId: string) {
  const project = unwrap(await supabase.from('projects').select('*').eq('id', projectId).single());
  const tables = await Promise.all(TABLES.map(async (table) => [table, await listRows(table, projectId)] as const));
  const assets = unwrap(await supabase.from('assets').select('*').eq('project_id', projectId));
  const versions = unwrap(await supabase.from('chapter_versions').select('*').eq('project_id', projectId).order('created_at'));
  const sessions = unwrap(await supabase.from('writing_sessions').select('*').eq('project_id', projectId));
  return { project, ...Object.fromEntries(tables), chapter_versions: versions, writing_sessions: sessions, assets };
}

export async function collectAccount(userId: string) {
  const profile = unwrap(await supabase.from('profiles').select('*').eq('id', userId).maybeSingle());
  const series = unwrap(await supabase.from('series').select('*'));
  const projects = unwrap(await supabase.from('projects').select('id'));
  const data = [];
  for (const project of projects) data.push(await collectProject(project.id));
  return { exportedAt: new Date().toISOString(), format: 'story-weavers.account.v1', profile, series, projects: data };
}

export const jsonBlob = (value: unknown) => new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' });
