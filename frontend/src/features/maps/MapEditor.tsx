import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import {
  ArrowDown, ArrowUp, Brush, Compass, Download, Eraser, Eye, EyeOff, Grid3x3, Hand, Lock, Magnet, Maximize, MousePointer2, Pentagon, Plus,
  Redo2, Route, Ruler, Sparkles, Trash2, Type, Undo2, Unlock, MapPin, ZoomIn, ZoomOut, ImagePlus,
} from 'lucide-react';
import { toast } from 'sonner';
import { Autosaver, type SaveState } from '../../lib/autosave';
import { Menu, Modal, SaveStatus } from '../../components/ui';
import { useConfirm } from '../../components/ui/confirm';
import { useCurrentProject } from '../../app/projectContext';
import { supabase } from '../../services/supabase';
import { friendlyError, unwrap } from '../../services/errors';
import { deleteAsset, uploadImage, useAssetUrl } from '../../services/assets';
import { rowsKey, useRows } from '../../services/rows';
import { logExport } from '../../services/projects';
import { downloadBlob, slugify } from '../../lib/format';
import type { Tables } from '../../types/database';
import { useUser } from '../auth/AuthProvider';
import { AiDialog, useAiEnabled, type ContextOption } from '../ai/AiDialog';
import { MapCanvas, type CanvasHandle, type Tool } from './MapCanvas';
import {
  addElement, addLayer, addPlan, commit, displayName, isLocked, moveLayer, PALETTE, redo, removeElement, removeLayer, startHistory,
  toSvg, translate, undo, updateElement, updateLayer, visibleElements, type History, type MapDocument, type MapElement,
} from './mapModel';

type MapRow = Tables<'maps'>;

/** Decoded locally: fetching a data: URL would need the content security policy loosened. */
const pngBlob = (dataUrl: string) => new Blob([Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(',') + 1)), (c) => c.charCodeAt(0))], { type: 'image/png' });

const TOOLS: { tool: Tool; label: string; key: string; icon: typeof Hand }[] = [
  { tool: 'select', label: 'Select', key: 'v', icon: MousePointer2 },
  { tool: 'pan', label: 'Pan', key: 'h', icon: Hand },
  { tool: 'brush', label: 'Terrain brush', key: 'b', icon: Brush },
  { tool: 'polygon', label: 'Region', key: 'p', icon: Pentagon },
  { tool: 'line', label: 'Route or river', key: 'l', icon: Route },
  { tool: 'point', label: 'Landmark', key: 'm', icon: MapPin },
  { tool: 'label', label: 'Text label', key: 't', icon: Type },
  { tool: 'erase', label: 'Erase', key: 'e', icon: Eraser },
  { tool: 'measure', label: 'Measure', key: 'r', icon: Ruler },
];
const HINTS: Partial<Record<Tool, string>> = {
  polygon: 'Click to add corners. Click the first corner, double-click or press Enter to close. Esc cancels.',
  line: 'Click to add points. Double-click or press Enter to finish. Esc cancels.',
  brush: 'Drag to paint terrain.', measure: 'Drag between two places.', erase: 'Click an element to remove it.',
};

/** Keeps the document saved, using the same serialized, revision-checked saver as the manuscript. */
function useMapSaver(map: MapRow) {
  const client = useQueryClient();
  const [saver, setSaver] = useState<Autosaver<MapDocument>>();
  const [state, setState] = useState<SaveState<MapDocument>>({ phase: 'idle' });

  useEffect(() => {
    const instance = new Autosaver<MapDocument>({
      revision: map.revision,
      save: async (document, revision) => {
        const result = unwrap(await supabase.rpc('save_map', { p_map_id: map.id, p_expected_revision: revision, p_document: document as never })) as unknown as
          { status: 'saved' | 'conflict'; revision: number; saved_at: string; document?: MapDocument };
        if (result.status === 'conflict') return { status: 'conflict', revision: result.revision, remote: result.document!, savedAt: result.saved_at };
        client.setQueryData<MapRow[]>(rowsKey('maps', map.project_id), (rows) => rows?.map((r) => r.id === map.id ? { ...r, document: document as never, revision: result.revision, updated_at: result.saved_at } : r));
        return { status: 'saved', revision: result.revision, savedAt: result.saved_at };
      },
    });
    setSaver(instance);
    const unsubscribe = instance.subscribe(setState);
    const warn = (event: BeforeUnloadEvent) => { if (instance.hasUnsavedChanges) event.preventDefault(); };
    const online = () => { if (instance.hasUnsavedChanges) instance.retry(); };
    window.addEventListener('beforeunload', warn);
    window.addEventListener('online', online);
    return () => {
      window.removeEventListener('beforeunload', warn);
      window.removeEventListener('online', online);
      unsubscribe();
      void instance.flush().finally(() => instance.dispose());
    };
    // The saver lives as long as the editor, which is keyed by map id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map.id]);

  return { saver, state };
}

export function MapEditor({ map, initial }: { map: MapRow; initial: MapDocument }) {
  const project = useCurrentProject();
  const user = useUser();
  const client = useQueryClient();
  const confirm = useConfirm();
  const aiEnabled = useAiEnabled();
  const entries = useRows('world_entries', project.id);
  const { saver, state } = useMapSaver(map);
  const [history, setHistory] = useState<History>(() => startHistory(initial));
  const [tool, setTool] = useState<Tool>('select');
  const [activeLayer, setActiveLayer] = useState(initial.layers.find((l) => !l.locked && l.visible)?.id ?? initial.layers[0]!.id);
  const [selected, setSelected] = useState<string | null>(null);
  const [snapping, setSnapping] = useState(true);
  const [colour, setColour] = useState('#b9bd93');
  const [scale, setScale] = useState(1);
  const [asking, setAsking] = useState<'map_plan' | 'map_image' | null>(null);
  const [painted, setPainted] = useState<string>();
  const [search, setSearch] = useState('');
  const canvas = useRef<CanvasHandle>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const background = useAssetUrl(map.background_asset_id);
  const paintedUrl = useAssetUrl(painted);

  const doc = history.present;
  const entryNames = new Map((entries.data ?? []).map((e) => [e.id, e.name]));
  const element = doc.elements.find((e) => e.id === selected);
  const layer = doc.layers.find((l) => l.id === activeLayer) ?? doc.layers[0]!;
  const nameOf = (e: MapElement) => displayName(e, e.linkedEntryId ? entryNames.get(e.linkedEntryId) : undefined);

  // The latest history is mirrored in a ref so that rapid changes never read a stale document.
  const latest = useRef(history);
  latest.current = history;
  const apply = useCallback((next: History) => {
    if (next === latest.current) return;
    latest.current = next;
    setHistory(next);
    saver?.change(next.present);
  }, [saver]);
  const change = useCallback((next: MapDocument) => apply(commit(latest.current, next)), [apply]);

  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable || document.querySelector('[role="dialog"]')) return;
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && key === 'z') { event.preventDefault(); apply(event.shiftKey ? redo(latest.current) : undo(latest.current)); return; }
      if ((event.ctrlKey || event.metaKey) && key === 'y') { event.preventDefault(); apply(redo(latest.current)); return; }
      if ((event.ctrlKey || event.metaKey) && key === 's') { event.preventDefault(); void saver?.flush(); return; }
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const present = latest.current.present;
      const current = present.elements.find((e) => e.id === selected);
      if ((event.key === 'Delete' || event.key === 'Backspace') && current && !isLocked(present, current)) { event.preventDefault(); change(removeElement(present, current.id)); setSelected(null); return; }
      if (event.key.startsWith('Arrow') && current && !isLocked(present, current)) {
        event.preventDefault();
        const step = event.shiftKey ? 25 : 4;
        const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
        const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
        change({ ...present, elements: present.elements.map((e) => e.id === current.id ? translate(e, dx / present.width, dy / present.height) : e) });
        return;
      }
      if (event.key === 'Escape') setSelected(null);
      const match = TOOLS.find((t) => t.key === key);
      if (match) setTool(match.tool);
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  }, [apply, change, saver, selected]);

  const patch = (values: Partial<MapElement>) => { if (element) change(updateElement(doc, element.id, values)); };
  const style = (values: MapElement['style']) => patch({ style: { ...element!.style, ...values } });

  const addFurniture = (type: 'compass' | 'scaleBar') => {
    const added = type === 'compass'
      ? addElement(doc, { type, layerId: activeLayer, name: 'Compass rose', at: { x: 0.91, y: 0.14 }, style: {} })
      : addElement(doc, { type, layerId: activeLayer, name: 'Scale', at: { x: 0.06, y: 0.93 }, length: 0.2, text: '100 miles', style: {} });
    change(added.doc);
    setSelected(added.id);
    setTool('select');
  };

  const dataUrl = async (url: string) => {
    const blob = await (await fetch(url)).blob();
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  };

  const exportMap = async (format: 'png' | 'svg' | 'json') => {
    try {
      const file = slugify(map.title) || 'map';
      if (format === 'png') downloadBlob(pngBlob(canvas.current!.toPng()), `${file}.png`);
      if (format === 'svg') {
        const art = background.data ? await dataUrl(background.data) : undefined;
        downloadBlob(new Blob([toSvgWith(art)], { type: 'image/svg+xml' }), `${file}.svg`);
      }
      if (format === 'json') downloadBlob(new Blob([JSON.stringify({ title: map.title, document: doc, generation: map.generation_metadata }, null, 2)], { type: 'application/json' }), `${file}.map.json`);
      await logExport(project.id, `map ${format}`);
    } catch (error) {
      toast.error(friendlyError(error).message);
    }
  };
  const toSvgWith = (art?: string) => toSvg(doc, { title: map.title, background: art, entryNames });

  const setBackground = async (assetId: string | null) => {
    const previous = map.background_asset_id;
    try {
      await saver?.flush();
      unwrap(await supabase.from('maps').update({ background_asset_id: assetId }).eq('id', map.id));
      if (previous && previous !== assetId) await deleteAsset(previous).catch(() => undefined);
      await client.invalidateQueries({ queryKey: rowsKey('maps', project.id) });
      toast.success(assetId ? 'Background set.' : 'Background removed.');
    } catch (error) {
      toast.error(friendlyError(error).message);
    }
  };

  const recordGeneration = async (provenance: object, request: string) => {
    const previous = (map.generation_metadata ?? {}) as { history?: unknown[] };
    await supabase.from('maps').update({ generation_metadata: { history: [...(previous.history ?? []), { ...provenance, request }].slice(-20) } as never }).eq('id', map.id);
  };

  const resolveConflict = (choice: 'mine' | 'theirs') => {
    if (choice === 'mine') void saver?.keepMine();
    else {
      const remote = saver?.adoptRemote();
      if (remote) { const next = startHistory(remote); latest.current = next; setHistory(next); setSelected(null); }
    }
  };

  const list = visibleElements(doc).filter((e) => nameOf(e).toLowerCase().includes(search.toLowerCase())).reverse();
  const options: ContextOption[] = (entries.data ?? []).map((e) => ({ type: 'world_entry', id: e.id, name: e.name }));
  const linked = entries.data?.find((e) => e.id === element?.linkedEntryId);
  const listKeys = (event: ReactKeyboardEvent, id: string) => { if (event.key === 'Enter') { setSelected(id); setTool('select'); } };

  return (
    <div className="space-y-3">
      <div role="toolbar" aria-label="Map tools" className="panel flex flex-wrap items-center gap-1 p-1.5">
        {TOOLS.map(({ tool: value, label, key, icon: Icon }) => (
          <button key={value} type="button" className="btn btn-quiet btn-sm btn-icon" aria-label={label} title={`${label} (${key.toUpperCase()})`} aria-pressed={tool === value} onClick={() => setTool(value)}><Icon size={15} /></button>
        ))}
        <span className="mx-1 h-6 w-px bg-line-strong" />
        <button type="button" className="btn btn-quiet btn-sm btn-icon" aria-label="Undo" title="Undo (Ctrl Z)" disabled={!history.past.length} onClick={() => apply(undo(latest.current))}><Undo2 size={15} /></button>
        <button type="button" className="btn btn-quiet btn-sm btn-icon" aria-label="Redo" title="Redo (Ctrl Shift Z)" disabled={!history.future.length} onClick={() => apply(redo(latest.current))}><Redo2 size={15} /></button>
        <span className="mx-1 h-6 w-px bg-line-strong" />
        <button type="button" className="btn btn-quiet btn-sm btn-icon" aria-label="Grid" title="Grid" aria-pressed={doc.grid} onClick={() => change({ ...doc, grid: !doc.grid })}><Grid3x3 size={15} /></button>
        <button type="button" className="btn btn-quiet btn-sm btn-icon" aria-label="Snapping" title="Snap to points and grid" aria-pressed={snapping} onClick={() => setSnapping((v) => !v)}><Magnet size={15} /></button>
        <button type="button" className="btn btn-quiet btn-sm btn-icon" aria-label="Add compass rose" title="Compass rose" onClick={() => addFurniture('compass')}><Compass size={15} /></button>
        <button type="button" className="btn btn-quiet btn-sm" onClick={() => addFurniture('scaleBar')}>Scale bar</button>
        <span className="mx-1 h-6 w-px bg-line-strong" />
        <button type="button" className="btn btn-quiet btn-sm btn-icon" aria-label="Zoom out" onClick={() => canvas.current?.zoom(1 / 1.25)}><ZoomOut size={15} /></button>
        <span className="meta w-11 text-center text-[10px]">{Math.round(scale * 100)}%</span>
        <button type="button" className="btn btn-quiet btn-sm btn-icon" aria-label="Zoom in" onClick={() => canvas.current?.zoom(1.25)}><ZoomIn size={15} /></button>
        <button type="button" className="btn btn-quiet btn-sm btn-icon" aria-label="Fit to view" title="Fit to view" onClick={() => canvas.current?.fit()}><Maximize size={15} /></button>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-1">
          <SaveStatus phase={state.phase} savedAt={state.savedAt ?? map.updated_at} onRetry={() => saver?.retry()} />
          <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" aria-label="Upload a background image"
            onChange={(e) => { const file = e.target.files?.[0]; if (file) void uploadImage(user.id, project.id, 'map-assets', file).then((a) => setBackground(a.id)).catch((err: unknown) => toast.error(friendlyError(err).message)); e.target.value = ''; }} />
          <Menu label="Background artwork" trigger={<><ImagePlus size={14} />Background</>} items={[
            { label: 'Upload an image', onSelect: () => fileInput.current?.click() },
            ...(aiEnabled ? [{ label: 'Paint with AI', onSelect: () => setAsking('map_image') }] : []),
            { label: 'Remove background', disabled: !map.background_asset_id, onSelect: () => void setBackground(null) },
          ]} />
          {aiEnabled ? <button type="button" className="btn btn-sm" onClick={() => setAsking('map_plan')}><Sparkles size={13} />Draft with AI</button> : null}
          <Menu label="Export map" trigger={<><Download size={14} />Export</>} items={[
            { label: 'PNG image', onSelect: () => void exportMap('png') },
            { label: 'SVG vector', onSelect: () => void exportMap('svg') },
            { label: 'Editable data (JSON)', onSelect: () => void exportMap('json') },
          ]} />
        </div>
      </div>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_290px]">
        <div>
          <div className="h-[55vh] min-h-80 border-[6px] border-walnut outline outline-1 outline-line-strong xl:h-[calc(100vh-19rem)]" style={{ background: '#1f1b17' }}>
            <MapCanvas ref={canvas} doc={doc} tool={tool} activeLayer={layer.id} selected={selected} snapping={snapping} brushColour={colour}
              background={background.data ?? undefined} entryNames={entryNames} onSelect={setSelected} onChange={change} onZoom={setScale} />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="meta text-[10px]">Drawing on {layer.name}{layer.locked || !layer.visible ? ' (locked or hidden)' : ''}</span>
            {(['brush', 'polygon', 'line'] as Tool[]).includes(tool) ? (
              <span className="flex gap-1" role="radiogroup" aria-label="Drawing colour">
                {PALETTE.map((c) => <button key={c.value} type="button" role="radio" aria-checked={colour === c.value} aria-label={c.name} title={c.name} className={`swatch h-5 w-5 border ${colour === c.value ? 'border-2 border-fg' : 'border-line-strong'}`} style={{ background: c.value }} onClick={() => setColour(c.value)} />)}
              </span>
            ) : null}
            {HINTS[tool] ? <span className="text-xs text-muted">{HINTS[tool]}</span> : null}
          </div>
        </div>

        <aside aria-label="Map panels" className="space-y-3 xl:max-h-[calc(100vh-15rem)] xl:overflow-y-auto">
          {element ? (
            <section className="panel space-y-2 p-3" aria-label="Properties">
              <div className="flex items-center justify-between"><h2 className="text-lg">Properties</h2><span className="stamp">{element.type === 'polyline' ? element.kind : element.type}</span></div>
              <label className="block"><span className="label">Name</span><input className="field" value={element.name} maxLength={120} onChange={(e) => patch({ name: e.target.value, ...(element.type === 'label' ? { text: e.target.value } : {}) } as Partial<MapElement>)} /></label>
              {element.type === 'annotation' || element.type === 'scaleBar' ? <label className="block"><span className="label">{element.type === 'scaleBar' ? 'Scale represents' : 'Text'}</span><input className="field" value={element.text} maxLength={element.type === 'scaleBar' ? 60 : 2000} onChange={(e) => patch({ text: e.target.value } as Partial<MapElement>)} /></label> : null}
              {element.type !== 'compass' ? (
                <div><span className="label">Colour</span>
                  <div className="flex flex-wrap gap-1">{PALETTE.map((c) => <button key={c.value} type="button" aria-label={`Set colour ${c.name}`} title={c.name} className="swatch h-5 w-5 border border-line-strong" style={{ background: c.value }} onClick={() => style(element.type === 'polyline' || element.type === 'scaleBar' ? { stroke: c.value } : { fill: c.value })} />)}</div>
                </div>
              ) : null}
              {element.type === 'polyline' || element.type === 'polygon' ? (
                <div className="flex items-end gap-2">
                  <label className="flex-1"><span className="label">Line width</span><input type="range" min={1} max={60} className="w-full" value={element.style.strokeWidth ?? 3} onChange={(e) => style({ strokeWidth: Number(e.target.value) })} /></label>
                  <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={element.style.dashed ?? false} onChange={(e) => style({ dashed: e.target.checked })} />Dashed</label>
                </div>
              ) : element.type !== 'compass' && element.type !== 'scaleBar' ? (
                <label className="block"><span className="label">Text size</span><input type="range" min={10} max={72} className="w-full" value={element.style.fontSize ?? 22} onChange={(e) => style({ fontSize: Number(e.target.value) })} /></label>
              ) : null}
              <label className="block"><span className="label">Layer</span><select className="field" value={element.layerId} onChange={(e) => patch({ layerId: e.target.value })}>{doc.layers.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
              <label className="block"><span className="label">World archive entry</span><select className="field" value={element.linkedEntryId ?? ''} onChange={(e) => patch({ linkedEntryId: e.target.value || null, syncLabel: Boolean(e.target.value) })}><option value="">Not linked</option>{entries.data?.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label>
              {linked ? (
                <div className="border border-line-strong p-2">
                  <p className="m-0 font-display text-xl">{linked.name}</p>
                  <p className="m-0 line-clamp-3 text-xs text-muted">{linked.summary || linked.description || 'No summary yet.'}</p>
                  <Link className="text-xs text-accent" to={`/projects/${project.id}/world?entry=${linked.id}`}>Open in the archive</Link>
                  <label className="mt-1 flex items-center gap-1.5 text-xs"><input type="checkbox" checked={element.syncLabel ?? false} onChange={(e) => patch({ syncLabel: e.target.checked })} />Label follows the entry’s name</label>
                </div>
              ) : null}
              <div className="flex justify-between gap-2">
                <button type="button" className="btn btn-sm" onClick={() => patch({ z: Math.max(...doc.elements.map((e) => e.z)) + 1 })}>Bring forward</button>
                <button type="button" className="btn btn-sm btn-danger" disabled={isLocked(doc, element)} onClick={() => { change(removeElement(doc, element.id)); setSelected(null); }}><Trash2 size={12} />Delete</button>
              </div>
            </section>
          ) : null}

          <section className="panel p-3" aria-label="Layers">
            <div className="mb-1 flex items-center justify-between"><h2 className="text-lg">Layers</h2><button type="button" className="btn btn-sm btn-icon" aria-label="Add layer" onClick={() => { const added = addLayer(doc, `Layer ${doc.layers.length + 1}`); change(added.doc); setActiveLayer(added.id); }}><Plus size={12} /></button></div>
            <ul className="m-0 list-none p-0">
              {[...doc.layers].reverse().map((l) => (
                <li key={l.id} className={`flex flex-wrap items-center justify-end gap-0.5 border-l-2 py-0.5 pl-1 ${l.id === layer.id ? 'border-brass bg-brass/10' : 'border-transparent'}`}>
                  <input type="radio" name="active-layer" className="h-6 w-6 shrink-0 accent-[var(--brass)]" aria-label={`Draw on ${l.name}`} checked={l.id === layer.id} onChange={() => setActiveLayer(l.id)} />
                  <input className="min-w-24 flex-1 bg-transparent px-1 text-xs" aria-label="Layer name" key={l.name} defaultValue={l.name} maxLength={60} onBlur={(e) => { const name = e.target.value.trim(); if (name && name !== l.name) change(updateLayer(doc, l.id, { name })); }} />
                  <button type="button" className="btn btn-quiet btn-sm !min-w-6 !px-0.5" aria-label={`${l.visible ? 'Hide' : 'Show'} ${l.name}`} onClick={() => change(updateLayer(doc, l.id, { visible: !l.visible }))}>{l.visible ? <Eye size={12} /> : <EyeOff size={12} />}</button>
                  <button type="button" className="btn btn-quiet btn-sm !min-w-6 !px-0.5" aria-label={`${l.locked ? 'Unlock' : 'Lock'} ${l.name}`} onClick={() => change(updateLayer(doc, l.id, { locked: !l.locked }))}>{l.locked ? <Lock size={12} /> : <Unlock size={12} />}</button>
                  <button type="button" className="btn btn-quiet btn-sm !min-w-6 !px-0" aria-label={`Raise ${l.name}`} onClick={() => change(moveLayer(doc, l.id, 1))}><ArrowUp size={11} /></button>
                  <button type="button" className="btn btn-quiet btn-sm !min-w-6 !px-0" aria-label={`Lower ${l.name}`} onClick={() => change(moveLayer(doc, l.id, -1))}><ArrowDown size={11} /></button>
                  <button type="button" className="btn btn-quiet btn-sm !min-w-6 !px-0.5" aria-label={`Delete layer ${l.name}`} disabled={doc.layers.length === 1}
                    onClick={async () => { const count = doc.elements.filter((e) => e.layerId === l.id).length; if (!count || await confirm({ title: `Delete layer “${l.name}”?`, message: `Its ${count} element(s) are removed. You can undo this.`, danger: true, confirmLabel: 'Delete layer' })) change(removeLayer(latest.current.present, l.id)); }}><Trash2 size={11} /></button>
                </li>
              ))}
            </ul>
          </section>

          <section className="panel p-3" aria-label="Elements">
            <h2 className="mb-1 text-lg">Places and shapes <span className="meta text-[10px]">{doc.elements.length}</span></h2>
            <input className="field !min-h-8 text-xs" aria-label="Find on map" placeholder="Find on the map" value={search} onChange={(e) => setSearch(e.target.value)} />
            <ul className="m-0 mt-1 max-h-48 list-none overflow-y-auto p-0">
              {list.map((e) => (
                <li key={e.id}><button type="button" className="index-row !py-1 text-xs" aria-current={e.id === selected} onClick={() => { setSelected(e.id); setTool('select'); }} onKeyDown={(event) => listKeys(event, e.id)}>
                  <span className="meta w-16 shrink-0 text-[9px]">{e.type === 'polyline' ? e.kind : e.type}</span><span className="truncate">{nameOf(e) || 'Unnamed'}</span>
                </button></li>
              ))}
            </ul>
            <p className="hint">Select here, then move with the arrow keys.</p>
          </section>
        </aside>
      </div>

      <AiDialog feature="map_plan" projectId={project.id} open={asking === 'map_plan'} onOpenChange={(v) => { if (!v) setAsking(null); }} options={options}>
        {(result, close, request) => (
          <div className="space-y-3">
            <h3 className="text-2xl">{result.output.title}</h3>
            <p className="text-sm">{result.output.regions.length} regions, {result.output.waterways.length} waterways, {result.output.routes.length} routes, {result.output.settlements.length + result.output.landmarks.length} places.</p>
            <p className="text-sm text-muted">{[...result.output.regions, ...result.output.settlements, ...result.output.landmarks].map((i) => i.name).join(' · ')}</p>
            <button type="button" className="btn btn-primary" onClick={() => { change(addPlan(latest.current.present, result.output)); void recordGeneration(result.provenance, request); toast.success('Added on new layers. Undo removes it.'); close(); }}>Add to the map as new layers</button>
          </div>
        )}
      </AiDialog>

      <AiDialog feature="map_image" projectId={project.id} open={asking === 'map_image'} onOpenChange={(v) => { if (!v) { setAsking(null); setPainted(undefined); } }} options={options}
        onDiscard={(result) => { setPainted(undefined); void deleteAsset(result.output.assetId).catch(() => undefined); }}>
        {(result, close, request) => (
          <PaintedPreview assetId={result.output.assetId} url={paintedUrl.data} onLoad={setPainted}
            onUse={() => { void setBackground(result.output.assetId).then(() => recordGeneration(result.provenance, request)); setPainted(undefined); close(); }}
            onDiscard={() => { void deleteAsset(result.output.assetId).catch(() => undefined); setPainted(undefined); close(); }} />
        )}
      </AiDialog>

      <Modal open={state.phase === 'conflict'} onOpenChange={() => undefined} title="This map changed elsewhere" description="It was saved from another window after you opened it. Nothing has been overwritten.">
        <p className="text-sm">Yours has {doc.elements.length} elements; the saved copy has {state.remote?.elements.length ?? 0}. Export yours first if you want both.</p>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button type="button" className="btn" onClick={() => void exportMap('json')}>Export mine</button>
          <button type="button" className="btn" onClick={() => resolveConflict('theirs')}>Use the saved copy</button>
          <button type="button" className="btn btn-primary" onClick={() => resolveConflict('mine')}>Keep mine</button>
        </div>
      </Modal>
    </div>
  );
}

function PaintedPreview({ assetId, url, onLoad, onUse, onDiscard }: { assetId: string; url: string | null | undefined; onLoad: (id: string) => void; onUse: () => void; onDiscard: () => void }) {
  useEffect(() => { onLoad(assetId); }, [assetId, onLoad]);
  return (
    <div className="space-y-3">
      {url ? <img src={url} alt="Generated background proposal" className="max-h-72 w-full border border-line-strong object-contain" /> : <p className="text-sm text-muted">Loading the artwork…</p>}
      <p className="text-xs text-muted">This is a flat picture to draw over. It is not itself editable.</p>
      <div className="flex gap-2"><button type="button" className="btn btn-primary" onClick={onUse}>Use as background</button><button type="button" className="btn" onClick={onDiscard}>Delete it</button></div>
    </div>
  );
}
