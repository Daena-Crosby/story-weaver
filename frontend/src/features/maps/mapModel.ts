import { mapDocumentSchema, type MapDocument, type MapElement, type MapLayer, type Point } from '@shared/mapSchema';
import type { MapPlan } from '@shared/aiSchemas';

export type { MapDocument, MapElement, MapLayer, Point };

export const isMapDocument = (value: unknown): value is MapDocument => mapDocumentSchema.safeParse(value).success;
export function parseMapDocument(value: unknown): MapDocument | null {
  const result = mapDocumentSchema.safeParse(value);
  return result.success ? result.data : null;
}

export const PALETTE = [
  { name: 'Ink', value: '#28231f' }, { name: 'Oxblood', value: '#633b43' }, { name: 'Forest', value: '#435447' }, { name: 'Brass', value: '#806641' },
  { name: 'River', value: '#4f6b73' }, { name: 'Sea', value: '#9db3b4' }, { name: 'Meadow', value: '#b9bd93' }, { name: 'Sand', value: '#d8c398' }, { name: 'Parchment', value: '#efe4cb' },
];
export const PARCHMENT = '#e8dbbd';
export const INK = '#28231f';

/* ---------------------------------------------------------------- history */

export type History = { past: MapDocument[]; present: MapDocument; future: MapDocument[] };
const LIMIT = 100;
export const startHistory = (present: MapDocument): History => ({ past: [], present, future: [] });
export const commit = (history: History, next: MapDocument): History =>
  next === history.present ? history : { past: [...history.past, history.present].slice(-LIMIT), present: next, future: [] };
export const undo = (history: History): History => history.past.length
  ? { past: history.past.slice(0, -1), present: history.past.at(-1)!, future: [history.present, ...history.future] } : history;
export const redo = (history: History): History => history.future.length
  ? { past: [...history.past, history.present], present: history.future[0]!, future: history.future.slice(1) } : history;

/* ---------------------------------------------------------------- editing */

export const clamp = (value: number) => Math.min(1, Math.max(0, value));
const stamp = () => new Date().toISOString();

type NewElement = MapElement extends infer E ? E extends MapElement ? Omit<E, 'id' | 'z' | 'createdAt' | 'updatedAt'> : never : never;

export function addElement(doc: MapDocument, element: NewElement): { doc: MapDocument; id: string } {
  const id = crypto.randomUUID();
  const z = doc.elements.reduce((max, e) => Math.max(max, e.z), 0) + 1;
  const now = stamp();
  return { id, doc: { ...doc, elements: [...doc.elements, { ...element, id, z, createdAt: now, updatedAt: now } as MapElement] } };
}

export const updateElement = (doc: MapDocument, id: string, patch: Partial<MapElement>): MapDocument => ({
  ...doc, elements: doc.elements.map((e) => e.id === id ? { ...e, ...patch, updatedAt: stamp() } as MapElement : e),
});

export const removeElement = (doc: MapDocument, id: string): MapDocument => ({ ...doc, elements: doc.elements.filter((e) => e.id !== id) });

export const pointsOf = (element: MapElement): Point[] => 'points' in element ? element.points : [element.at];

/** Moves an element, stopping at the map edge so its shape is never distorted. */
export function translate(element: MapElement, dx: number, dy: number): MapElement {
  const points = pointsOf(element);
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const safeX = Math.min(1 - Math.max(...xs), Math.max(-Math.min(...xs), dx));
  const safeY = Math.min(1 - Math.max(...ys), Math.max(-Math.min(...ys), dy));
  const shift = (p: Point) => ({ x: clamp(p.x + safeX), y: clamp(p.y + safeY) });
  return ('points' in element ? { ...element, points: element.points.map(shift) } : { ...element, at: shift(element.at) }) as MapElement;
}

export function addLayer(doc: MapDocument, name: string): { doc: MapDocument; id: string } {
  const id = crypto.randomUUID();
  return { id, doc: { ...doc, layers: [...doc.layers, { id, name: name.slice(0, 60) || 'Layer', visible: true, locked: false }] } };
}
export const updateLayer = (doc: MapDocument, id: string, patch: Partial<MapLayer>): MapDocument => ({ ...doc, layers: doc.layers.map((l) => l.id === id ? { ...l, ...patch } : l) });
export const removeLayer = (doc: MapDocument, id: string): MapDocument => doc.layers.length <= 1 ? doc : ({
  ...doc, layers: doc.layers.filter((l) => l.id !== id), elements: doc.elements.filter((e) => e.layerId !== id),
});
export function moveLayer(doc: MapDocument, id: string, delta: number): MapDocument {
  const from = doc.layers.findIndex((l) => l.id === id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= doc.layers.length) return doc;
  const layers = [...doc.layers];
  [layers[from], layers[to]] = [layers[to]!, layers[from]!];
  return { ...doc, layers };
}

/** Draw order: layers bottom to top, then z within a layer. */
export function visibleElements(doc: MapDocument): MapElement[] {
  const order = new Map(doc.layers.map((l, i) => [l.id, { i, visible: l.visible }]));
  return doc.elements.filter((e) => order.get(e.layerId)?.visible)
    .sort((a, b) => order.get(a.layerId)!.i - order.get(b.layerId)!.i || a.z - b.z);
}

export const isLocked = (doc: MapDocument, element: MapElement) => doc.layers.find((l) => l.id === element.layerId)?.locked ?? false;

/** Snaps to a nearby vertex first, then to the grid. `tolerance` is in map pixels. */
export function snap(doc: MapDocument, point: Point, tolerance: number, gridStep = 50): Point {
  let best: Point | null = null;
  let distance = tolerance;
  for (const element of visibleElements(doc)) {
    for (const candidate of pointsOf(element)) {
      const d = Math.hypot((candidate.x - point.x) * doc.width, (candidate.y - point.y) * doc.height);
      if (d < distance) { best = candidate; distance = d; }
    }
  }
  if (best) return best;
  if (!doc.grid) return point;
  const round = (v: number, size: number) => clamp(Math.round((v * size) / gridStep) * gridStep / size);
  return { x: round(point.x, doc.width), y: round(point.y, doc.height) };
}

export const distancePx = (doc: MapDocument, a: Point, b: Point) => Math.hypot((b.x - a.x) * doc.width, (b.y - a.y) * doc.height);

export const displayName = (element: MapElement, entryName?: string) => element.syncLabel && entryName ? entryName : ('text' in element && element.text) || element.name;

/* ---------------------------------------------------------------- AI proposal */

/** Adds a proposal on its own layers, leaving everything already drawn untouched. */
export function addPlan(doc: MapDocument, plan: MapPlan): MapDocument {
  let next = doc;
  const layer = (name: string) => { const added = addLayer(next, `AI · ${name}`); next = added.doc; return added.id; };
  const push = (element: NewElement) => { next = addElement(next, element).doc; };
  const centroid = (points: Point[]) => ({ x: points.reduce((s, p) => s + p.x, 0) / points.length, y: points.reduce((s, p) => s + p.y, 0) / points.length });

  const regions = plan.regions.length ? layer('Regions') : '';
  const water = plan.waterways.length ? layer('Waterways') : '';
  const routes = plan.routes.length ? layer('Routes') : '';
  const places = plan.settlements.length || plan.landmarks.length ? layer('Places') : '';
  const labels = plan.regions.length ? layer('Region names') : '';

  for (const region of plan.regions) {
    const fill = /sea|ocean|lake|water/i.test(region.terrain) ? '#9db3b4' : /forest|wood/i.test(region.terrain) ? '#b9bd93' : /desert|sand|coast/i.test(region.terrain) ? '#d8c398' : '#efe4cb';
    push({ type: 'polygon', layerId: regions, name: region.name, points: region.points, style: { fill, stroke: '#806641', strokeWidth: 2, opacity: 0.9 } });
    push({ type: 'label', layerId: labels, name: region.name, text: region.name, at: centroid(region.points), style: { fill: INK, fontSize: 28 } });
  }
  for (const way of plan.waterways) push({ type: 'polyline', kind: 'water', layerId: water, name: way.name, points: way.points, style: { stroke: '#4f6b73', strokeWidth: 5 } });
  for (const route of plan.routes) push({ type: 'polyline', kind: 'route', layerId: routes, name: route.name, points: route.points, style: { stroke: '#633b43', strokeWidth: 2.5, dashed: true } });
  for (const place of plan.settlements) push({ type: 'point', layerId: places, name: place.name, at: { x: place.x, y: place.y }, style: { fill: INK } });
  for (const mark of plan.landmarks) push({ type: 'point', layerId: places, name: mark.name, at: { x: mark.x, y: mark.y }, style: { fill: '#633b43' } });
  return next;
}

/* ---------------------------------------------------------------- SVG */

const xml = (value: string) => value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!)
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
const round = (value: number) => Math.round(value * 100) / 100;

/** Vector export built from the data, so it matches what is stored. A raster background is embedded as-is. */
export function toSvg(doc: MapDocument, options: { title?: string; background?: string; entryNames?: Map<string, string> } = {}): string {
  const { width, height } = doc;
  const px = (p: Point) => ({ x: round(p.x * width), y: round(p.y * height) });
  const text = (x: number, y: number, value: string, size: number, fill: string, anchor = 'start') =>
    `<text x="${x}" y="${y}" font-family="Cormorant Garamond, Georgia, serif" font-size="${size}" fill="${fill}" text-anchor="${anchor}">${xml(value)}</text>`;

  const body = visibleElements(doc).map((element) => {
    const s = element.style;
    const opacity = s.opacity === undefined ? '' : ` opacity="${s.opacity}"`;
    const name = displayName(element, element.linkedEntryId ? options.entryNames?.get(element.linkedEntryId) : undefined);
    const dash = s.dashed ? ` stroke-dasharray="${(s.strokeWidth ?? 2) * 4} ${(s.strokeWidth ?? 2) * 3}"` : '';
    if (element.type === 'polygon' || element.type === 'polyline') {
      const points = element.points.map((p) => { const at = px(p); return `${at.x},${at.y}`; }).join(' ');
      return element.type === 'polygon'
        ? `<polygon points="${points}" fill="${s.fill ?? '#efe4cb'}" stroke="${s.stroke ?? INK}" stroke-width="${s.strokeWidth ?? 2}"${dash}${opacity}><title>${xml(name)}</title></polygon>`
        : `<polyline points="${points}" fill="none" stroke="${s.stroke ?? INK}" stroke-width="${s.strokeWidth ?? 3}" stroke-linecap="round" stroke-linejoin="round"${dash}${opacity}><title>${xml(name)}</title></polyline>`;
    }
    const { x, y } = px(element.at);
    switch (element.type) {
      case 'point': return `<g${opacity}><circle cx="${x}" cy="${y}" r="7" fill="${s.fill ?? INK}" stroke="${PARCHMENT}" stroke-width="2"/>${name ? text(x + 12, y + 6, name, s.fontSize ?? 20, INK) : ''}</g>`;
      case 'label': return `<g${opacity}>${text(x, y, name, s.fontSize ?? 24, s.fill ?? INK, 'middle')}</g>`;
      case 'annotation': return `<g${opacity}>${text(x, y, name, s.fontSize ?? 15, s.fill ?? '#633b43')}</g>`;
      case 'compass': return `<g transform="translate(${x} ${y})" stroke="${s.stroke ?? INK}" fill="${s.fill ?? '#806641'}"><path d="M0-48L9-9 48 0 9 9 0 48-9 9-48 0-9-9Z"/><circle r="6" fill="${PARCHMENT}"/>${text(0, -56, 'N', 20, INK, 'middle')}</g>`;
      case 'scaleBar': {
        const length = round(element.length * width);
        return `<g stroke="${s.stroke ?? INK}" stroke-width="3"><path d="M${x} ${y}h${length}M${x} ${y - 7}v14M${x + length / 2} ${y - 5}v10M${x + length} ${y - 7}v14" fill="none"/>${text(x + length / 2, y - 12, element.text, 16, INK, 'middle').replace('<text ', '<text stroke="none" ')}</g>`;
      }
    }
  }).join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<title>${xml(options.title ?? 'Map')}</title>
<rect width="${width}" height="${height}" fill="${PARCHMENT}"/>
${options.background ? `<image href="${xml(options.background)}" xlink:href="${xml(options.background)}" width="${width}" height="${height}" preserveAspectRatio="xMidYMid slice"/>` : ''}
${body}
</svg>`;
}
