import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { Search } from 'lucide-react';
import { Modal } from '../../components/ui';
import { supabase } from '../../services/supabase';
import { friendlyError, unwrap } from '../../services/errors';

export type SearchResult = { entity_type: string; entity_id: string; project_id: string; project_title: string; title: string; snippet: string; rank: number };

const LABELS: Record<string, string> = { project: 'Project', chapter: 'Chapter', character: 'Character', scene: 'Scene', world_entry: 'World entry' };

export function resultPath(result: Pick<SearchResult, 'entity_type' | 'entity_id' | 'project_id'>): string {
  const base = `/projects/${result.project_id}`;
  switch (result.entity_type) {
    case 'chapter': return `${base}/write/${result.entity_id}`;
    case 'character': return `${base}/characters?select=${result.entity_id}`;
    case 'scene': return `${base}/plot?scene=${result.entity_id}`;
    case 'world_entry': return `${base}/world?entry=${result.entity_id}`;
    default: return `${base}/overview`;
  }
}

export async function searchWorkspace(query: string, projectId?: string): Promise<SearchResult[]> {
  return unwrap(await supabase.rpc('search_workspace', { p_query: query, ...(projectId ? { p_project_id: projectId } : {}) })) as SearchResult[];
}

export function SearchDialog({ open, onOpenChange, projectId }: { open: boolean; onOpenChange: (open: boolean) => void; projectId?: string }) {
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [scopeToProject, setScope] = useState(true);
  const [active, setActive] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const scope = scopeToProject ? projectId : undefined;

  useEffect(() => { const timer = setTimeout(() => setQuery(text.trim()), 180); return () => clearTimeout(timer); }, [text]);
  useEffect(() => { setActive(0); }, [query, scope]);
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [active]);

  const results = useQuery({ queryKey: ['search', query, scope], enabled: open && query.length > 0, queryFn: () => searchWorkspace(query, scope) });
  const items = results.data ?? [];

  const go = (result: SearchResult) => { onOpenChange(false); setText(''); navigate(resultPath(result)); };
  const keys = (event: KeyboardEvent) => {
    if (event.key === 'ArrowDown') { event.preventDefault(); setActive((i) => Math.min(i + 1, items.length - 1)); }
    if (event.key === 'ArrowUp') { event.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
    if (event.key === 'Enter' && items[active]) { event.preventDefault(); go(items[active]); }
  };

  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Search the archive" wide>
      <div className="relative">
        <Search size={15} className="absolute left-3 top-3 text-muted" aria-hidden="true" />
        <input autoFocus className="field pl-9" placeholder="Chapters, characters, scenes, lore…" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={keys}
          role="combobox" aria-expanded={items.length > 0} aria-controls="search-results" aria-activedescendant={items[active] ? `result-${items[active].entity_id}` : undefined} aria-label="Search" />
      </div>
      {projectId ? <label className="mt-2 flex items-center gap-2 text-xs text-muted"><input type="checkbox" checked={scopeToProject} onChange={(e) => setScope(e.target.checked)} />This project only</label> : null}
      <p className="meta mt-3" role="status">
        {!query ? 'Type to search' : results.isFetching ? 'Searching…' : results.error ? friendlyError(results.error).message : `${items.length} result${items.length === 1 ? '' : 's'}`}
      </p>
      <ul id="search-results" ref={list} role="listbox" aria-label="Search results" className="mt-2 max-h-[46vh] overflow-y-auto">
        {items.map((result, index) => (
          <li key={result.entity_id} id={`result-${result.entity_id}`} role="option" aria-selected={index === active}>
            <button type="button" tabIndex={-1} className="index-row flex-col !items-start !gap-0.5" aria-current={index === active} onClick={() => go(result)} onMouseEnter={() => setActive(index)}>
              <span className="meta">{LABELS[result.entity_type]} · {result.project_title}</span>
              <span className="font-display text-lg">{result.title || 'Untitled'}</span>
              {result.snippet ? <span className="text-xs text-muted">{result.snippet}</span> : null}
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
