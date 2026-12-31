import { describe, expect, it } from 'vitest';
import { blankMap, mapDocumentSchema } from '@shared/mapSchema';
import { mapPlanSchema } from '@shared/aiSchemas';
import { FIXTURE_REPLIES } from '../../../backend/supabase/functions/_shared/fixtures';
import { addElement, addPlan, commit, redo, snap, startHistory, toSvg, translate, undo, visibleElements, updateLayer } from '../../src/features/maps/mapModel';
import { convertLegacyMap } from '../../src/features/library/legacyImport';

const withPoint = () => addElement(blankMap(1000, 500), { type: 'point', layerId: 'settlements', name: 'Wick <&> "Quay"', at: { x: 0.5, y: 0.5 }, style: {} });

describe('map document', () => {
  it('rejects out-of-bounds geometry and elements on missing layers', () => {
    const { doc } = withPoint();
    expect(mapDocumentSchema.safeParse(doc).success).toBe(true);
    expect(mapDocumentSchema.safeParse({ ...doc, elements: [{ ...doc.elements[0], at: { x: 1.2, y: 0 } }] }).success).toBe(false);
    expect(mapDocumentSchema.safeParse({ ...doc, elements: [{ ...doc.elements[0], layerId: 'nowhere' }] }).success).toBe(false);
  });

  it('undoes and redoes without losing the branch', () => {
    const start = startHistory(blankMap());
    const next = commit(start, withPoint().doc);
    expect(undo(next).present).toBe(start.present);
    expect(redo(undo(next)).present).toBe(next.present);
    expect(commit(undo(next), blankMap()).future).toEqual([]);
  });

  it('stops moves at the edge without distorting shapes, and snaps to vertices', () => {
    const { doc } = addElement(blankMap(1000, 500), { type: 'polyline', kind: 'route', layerId: 'routes', name: 'r', points: [{ x: 0.8, y: 0.5 }, { x: 0.9, y: 0.5 }], style: {} });
    const moved = translate(doc.elements[0]!, 0.5, 0);
    expect('points' in moved && moved.points.map((p) => Math.round(p.x * 100))).toEqual([90, 100]);
    expect(snap(doc, { x: 0.803, y: 0.502 }, 10)).toEqual({ x: 0.8, y: 0.5 });
  });

  it('omits hidden layers and escapes text in SVG', () => {
    const { doc } = withPoint();
    const svg = toSvg(doc, { title: '<script>' });
    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(svg).toContain('Wick &lt;&amp;&gt; &quot;Quay&quot;');
    expect(svg).not.toContain('<script>');
    const hidden = updateLayer(doc, 'settlements', { visible: false });
    expect(visibleElements(hidden)).toEqual([]);
    expect(toSvg(hidden)).not.toContain('Wick');
  });

  it('adds an AI plan as editable elements on new layers, leaving existing work alone', () => {
    const { doc } = withPoint();
    const next = addPlan(doc, mapPlanSchema.parse(FIXTURE_REPLIES.map_plan));
    expect(next.elements[0]).toBe(doc.elements[0]);
    expect(next.layers.slice(doc.layers.length).every((l) => l.name.startsWith('AI · '))).toBe(true);
    expect(new Set(next.elements.map((e) => e.type))).toEqual(new Set(['point', 'polygon', 'polyline', 'label']));
    expect(mapDocumentSchema.safeParse(next).success).toBe(true);
  });

  it('rejects a plan with duplicate names', () => {
    expect(mapPlanSchema.safeParse({ title: 't', settlements: [{ name: 'A', x: 0, y: 0 }, { name: 'a', x: 1, y: 1 }] }).success).toBe(false);
  });

  it('converts maps drawn in the first prototype', () => {
    const doc = convertLegacyMap(JSON.stringify({ marks: [{ type: 'label', x: 450, y: 260, text: 'Mid' }], lines: [{ points: '0,0 900,520' }] }));
    expect(mapDocumentSchema.safeParse(doc).success).toBe(true);
    expect(doc.elements).toHaveLength(2);
    expect(doc.elements.find((e) => e.type === 'label')).toMatchObject({ text: 'Mid', at: { x: 0.5, y: 0.5 } });
  });
});
