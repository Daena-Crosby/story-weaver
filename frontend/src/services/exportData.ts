import { supabase } from './supabase';
import { unwrap } from './errors';
import { readAll } from './readAll';
import { listRows, type ProjectTable } from './rows';

const TABLES: ProjectTable[] = ['chapters', 'characters', 'character_relationships', 'character_arc_milestones', 'scenes', 'scene_characters',
  'plot_points', 'plot_point_scenes', 'world_categories', 'world_entries', 'world_entry_links', 'entity_references', 'maps'];

/** Fails for any project the signed-in account does not own: Row Level Security hides it. */
const ownProject = async (projectId: string) => unwrap(await supabase.from('projects').select('*').eq('id', projectId).single());

/** Everything belonging to a project, as portable JSON. Stored image files are listed, not embedded. */
export async function collectProject(projectId: string) {
  const project = await ownProject(projectId);
  const tables = await Promise.all(TABLES.map(async (table) => [table, await listRows(table, projectId)] as const));
  const assets = await readAll((from, to) => supabase.from('assets').select('*').eq('project_id', projectId).order('id').range(from, to));
  const versions = await readAll((from, to) => supabase.from('chapter_versions').select('*').eq('project_id', projectId).order('created_at').order('id').range(from, to));
  const sessions = await readAll((from, to) => supabase.from('writing_sessions').select('*').eq('project_id', projectId).order('started_at').order('id').range(from, to));
  return { project, ...Object.fromEntries(tables), chapter_versions: versions, writing_sessions: sessions, assets };
}

/** The records a readable story bible is written from. */
export async function collectStoryBible(projectId: string) {
  const project = await ownProject(projectId);
  const [chapters, characters, relationships, milestones, categories, entries, links, scenes, sceneCharacters, plotPoints, maps] = await Promise.all([
    listRows('chapters', projectId), listRows('characters', projectId), listRows('character_relationships', projectId),
    listRows('character_arc_milestones', projectId), listRows('world_categories', projectId), listRows('world_entries', projectId),
    listRows('world_entry_links', projectId), listRows('scenes', projectId), listRows('scene_characters', projectId),
    listRows('plot_points', projectId), listRows('maps', projectId),
  ]);
  return { project, chapters, characters, relationships, milestones, categories, entries, links, scenes, sceneCharacters, plotPoints, maps };
}

export type StoryBibleData = Awaited<ReturnType<typeof collectStoryBible>>;

export async function collectAccount(userId: string) {
  const profile = unwrap(await supabase.from('profiles').select('*').eq('id', userId).maybeSingle());
  const reminders = unwrap(await supabase.from('reminder_settings').select('enabled, remind_at'));
  const dailyWords = await readAll((from, to) => supabase.from('daily_word_totals').select('local_date, words').order('local_date').range(from, to));
  const series = await readAll((from, to) => supabase.from('series').select('*').order('id').range(from, to));
  const projects = await readAll<{ id: string }>((from, to) => supabase.from('projects').select('id').order('id').range(from, to));
  const data = [];
  for (const project of projects) data.push(await collectProject(project.id));
  return { exportedAt: new Date().toISOString(), format: 'story-weavers.account.v1', profile, reminders, daily_word_totals: dailyWords, series, projects: data };
}

export const jsonBlob = (value: unknown) => new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' });
