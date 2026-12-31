import { z } from 'zod';

/** Coordinates are normalised to 0–1 so a map can be re-sized without moving its contents. */
const unit = z.number().min(0).max(1);
export const pointSchema = z.object({ x: unit, y: unit });
export type Point = z.infer<typeof pointSchema>;

const colour = z.string().regex(/^#[0-9a-fA-F]{6}$/);
export const styleSchema = z.object({
  stroke: colour.optional(),
  fill: colour.optional(),
  strokeWidth: z.number().min(0.5).max(80).optional(),
  fontSize: z.number().min(8).max(96).optional(),
  opacity: z.number().min(0.05).max(1).optional(),
  dashed: z.boolean().optional(),
});
export type MapStyle = z.infer<typeof styleSchema>;

export const layerSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(60),
  visible: z.boolean(),
  locked: z.boolean(),
});
export type MapLayer = z.infer<typeof layerSchema>;

const base = {
  id: z.string().min(1).max(64),
  layerId: z.string().min(1).max(64),
  name: z.string().max(120),
  z: z.number().int(),
  style: styleSchema,
  linkedEntryId: z.string().uuid().nullable().optional(),
  syncLabel: z.boolean().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
};

export const elementSchema = z.discriminatedUnion('type', [
  z.object({ ...base, type: z.literal('point'), at: pointSchema }),
  z.object({ ...base, type: z.literal('label'), at: pointSchema, text: z.string().max(200) }),
  z.object({ ...base, type: z.literal('annotation'), at: pointSchema, text: z.string().max(2000) }),
  z.object({ ...base, type: z.literal('polyline'), kind: z.enum(['route', 'terrain', 'water', 'border']), points: z.array(pointSchema).min(2).max(4000) }),
  z.object({ ...base, type: z.literal('polygon'), points: z.array(pointSchema).min(3).max(4000) }),
  z.object({ ...base, type: z.literal('compass'), at: pointSchema }),
  z.object({ ...base, type: z.literal('scaleBar'), at: pointSchema, length: unit, text: z.string().max(60) }),
]);
export type MapElement = z.infer<typeof elementSchema>;
export type MapElementType = MapElement['type'];

export const mapDocumentSchema = z.object({
  version: z.literal(1),
  width: z.number().int().min(200).max(8000),
  height: z.number().int().min(200).max(8000),
  projection: z.string().max(60),
  grid: z.boolean(),
  layers: z.array(layerSchema).min(1).max(40),
  elements: z.array(elementSchema).max(5000),
}).superRefine((doc, ctx) => {
  const layerIds = new Set(doc.layers.map((l) => l.id));
  if (layerIds.size !== doc.layers.length) ctx.addIssue({ code: 'custom', message: 'Layer ids must be unique.' });
  const seen = new Set<string>();
  for (const element of doc.elements) {
    if (seen.has(element.id)) ctx.addIssue({ code: 'custom', message: `Duplicate element id ${element.id}.` });
    seen.add(element.id);
    if (!layerIds.has(element.layerId)) ctx.addIssue({ code: 'custom', message: `Element ${element.id} refers to a missing layer.` });
  }
});
export type MapDocument = z.infer<typeof mapDocumentSchema>;

export const DEFAULT_LAYERS: MapLayer[] = [
  ['terrain', 'Terrain & geography'], ['water', 'Waterways'], ['political', 'Political boundaries'], ['routes', 'Routes'],
  ['settlements', 'Settlements'], ['interest', 'Points of interest'], ['labels', 'Labels'],
].map(([id, name]) => ({ id: id!, name: name!, visible: true, locked: false }));

export function blankMap(width = 1600, height = 1000): MapDocument {
  return { version: 1, width, height, projection: 'Fictional plane', grid: false, layers: DEFAULT_LAYERS.map((l) => ({ ...l })), elements: [] };
}
