import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import type { Database, Tables, TablesInsert, TablesUpdate } from '../types/database';
import { supabase } from './supabase';
import { friendlyError, unwrap } from './errors';

export type ProjectTable =
  | 'chapters' | 'characters' | 'character_relationships' | 'character_arc_milestones' | 'scenes' | 'scene_characters'
  | 'plot_points' | 'plot_point_scenes' | 'world_categories' | 'world_entries' | 'world_entry_links' | 'entity_references' | 'maps';

const ORDER: Record<ProjectTable, string[]> = {
  chapters: ['sort_order'], characters: ['sort_order', 'name'], character_relationships: ['created_at'],
  character_arc_milestones: ['sequence', 'created_at'], scenes: ['sort_order', 'created_at'], scene_characters: ['scene_id'],
  plot_points: ['sequence', 'created_at'], plot_point_scenes: ['plot_point_id'], world_categories: ['sort_order', 'name'],
  world_entries: ['name'], world_entry_links: ['created_at'], entity_references: ['created_at'], maps: ['created_at'],
};

// The typed client cannot express "any one of these tables", so this is the single untyped seam.
type Untyped = { from: (table: string) => any }; // eslint-disable-line @typescript-eslint/no-explicit-any
const db = supabase as unknown as Untyped;

export async function listRows<T extends ProjectTable>(table: T, projectId: string): Promise<Tables<T>[]> {
  const rows: Tables<T>[] = [];
  const page = 1000;
  for (let from = 0; ; from += page) {
    let query = db.from(table).select('*').eq('project_id', projectId);
    for (const column of ORDER[table]) query = query.order(column);
    const batch = unwrap<Tables<T>[]>(await query.range(from, from + page - 1));
    rows.push(...batch);
    if (batch.length < page) return rows;
  }
}

export async function insertRow<T extends ProjectTable>(table: T, values: TablesInsert<T>): Promise<Tables<T>> {
  return unwrap(await db.from(table).insert(values).select('*').single());
}

export async function updateRow<T extends ProjectTable>(table: T, id: string, patch: TablesUpdate<T>): Promise<Tables<T>> {
  return unwrap(await db.from(table).update(patch).eq('id', id).select('*').single());
}

export async function deleteRows(table: ProjectTable, match: Record<string, string>): Promise<void> {
  let query = db.from(table).delete();
  for (const [column, value] of Object.entries(match)) query = query.eq(column, value);
  unwrap(await query);
}

export const reorder = async (table: Database['public']['Functions']['reorder_items']['Args']['p_table'], projectId: string, ids: string[]) => {
  unwrap(await supabase.rpc('reorder_items', { p_table: table, p_project_id: projectId, p_ids: ids }));
};

export const rowsKey = (table: ProjectTable, projectId: string) => ['rows', projectId, table] as const;

export function useRows<T extends ProjectTable>(table: T, projectId: string) {
  return useQuery({ queryKey: rowsKey(table, projectId), queryFn: () => listRows(table, projectId) });
}

/** For field-level autosave: updates the one cached row instead of refetching the whole project. */
export function useSaveRow<T extends 'characters' | 'scenes' | 'world_entries'>(table: T, projectId: string, id: string) {
  const client = useQueryClient();
  return async (patch: TablesUpdate<T>) => {
    const saved = await updateRow(table, id, patch);
    client.setQueryData<Tables<T>[]>(rowsKey(table, projectId), (rows) => rows?.map((row) => (row as { id: string }).id === id ? saved : row));
    void client.invalidateQueries({ queryKey: ['activity', projectId] });
  };
}

/** A mutation that refreshes the project's data and reports failures. */
export function useProjectMutation<TArgs, TResult>(projectId: string, work: (args: TArgs) => Promise<TResult>, success?: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: work,
    onSuccess: () => { if (success) toast.success(success); },
    onError: (error) => { toast.error(friendlyError(error).message); },
    onSettled: () => Promise.all([
      client.invalidateQueries({ queryKey: ['rows', projectId] }),
      client.invalidateQueries({ queryKey: ['summaries'] }),
      client.invalidateQueries({ queryKey: ['activity', projectId] }),
    ]),
  });
}
