import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Circle, Group, Image as KonvaImage, Layer, Line, Rect, Shape, Stage, Text } from 'react-konva';
import type Konva from 'konva';
import type { KonvaEventObject } from 'konva/lib/Node';
import {
  addElement, clamp, distancePx, displayName, INK, isLocked, PARCHMENT, pointsOf, removeElement, snap, translate, updateElement, visibleElements,
  type MapDocument, type MapElement, type Point,
} from './mapModel';

export type Tool = 'select' | 'pan' | 'brush' | 'polygon' | 'line' | 'point' | 'label' | 'erase' | 'measure';

export type CanvasHandle = { fit: () => void; zoom: (factor: number) => void; toPng: () => string };

type Props = {
  doc: MapDocument;
  tool: Tool;
  activeLayer: string;
  selected: string | null;
  snapping: boolean;
  brushColour: string;
  background?: string;
  entryNames: Map<string, string>;
  onSelect: (id: string | null) => void;
  onChange: (doc: MapDocument) => void;
  onZoom: (scale: number) => void;
};

function useImage(src: string | undefined) {
  const [image, setImage] = useState<HTMLImageElement>();
  useEffect(() => {
    setImage(undefined);
    if (!src) return;
    const next = new window.Image();
    next.crossOrigin = 'anonymous';
    next.onload = () => setImage(next);
    next.src = src;
    return () => { next.onload = null; };
  }, [src]);
  return image;
}

const flat = (doc: MapDocument, points: Point[]) => points.flatMap((p) => [p.x * doc.width, p.y * doc.height]);

export const MapCanvas = forwardRef<CanvasHandle, Props>(function MapCanvas(
  { doc, tool, activeLayer, selected, snapping, brushColour, background, entryNames, onSelect, onChange, onZoom }, ref,
) {
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<Konva.Stage>(null);
  const overlay = useRef<Konva.Layer>(null);
  // Nothing is drawn until the container has been measured, so the first fit uses its real size.
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [view, setView] = useState({ x: 0, y: 0, scale: 0.5 });
  const [draft, setDraft] = useState<Point[]>([]);
  const [cursor, setCursor] = useState<Point | null>(null);
  const [measure, setMeasure] = useState<[Point, Point] | null>(null);
  const drawing = useRef(false);
  const fitted = useRef(false);
  const image = useImage(background);
  const layerLocked = doc.layers.find((l) => l.id === activeLayer)?.locked || !doc.layers.find((l) => l.id === activeLayer)?.visible;

  const fit = () => {
    const scale = Math.min(size.width / doc.width, size.height / doc.height) * 0.96;
    setView({ scale, x: (size.width - doc.width * scale) / 2, y: (size.height - doc.height * scale) / 2 });
  };

  const zoomAt = (factor: number, anchor = { x: size.width / 2, y: size.height / 2 }) => setView((v) => {
    const scale = Math.min(6, Math.max(0.08, v.scale * factor));
    return { scale, x: anchor.x - ((anchor.x - v.x) / v.scale) * scale, y: anchor.y - ((anchor.y - v.y) / v.scale) * scale };
  });

  useEffect(() => {
    const element = host.current!;
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry!.contentRect.width, height: entry!.contentRect.height }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => { if (!fitted.current && size.width > 0 && size.height > 0) { fit(); fitted.current = true; } });
  useEffect(() => { onZoom(view.scale); }, [view.scale, onZoom]);
  useEffect(() => { setDraft([]); setMeasure(null); }, [tool]);

  useImperativeHandle(ref, () => ({
    fit,
    zoom: (factor: number) => zoomAt(factor),
    toPng: () => {
      const node = stage.current!;
      const previous = { x: node.x(), y: node.y(), scale: node.scaleX() };
      overlay.current!.hide();
      node.position({ x: 0, y: 0 });
      node.scale({ x: 1, y: 1 });
      const ratio = Math.min(2, 4096 / Math.max(doc.width, doc.height));
      try {
        return node.toDataURL({ x: 0, y: 0, width: doc.width, height: doc.height, pixelRatio: ratio });
      } finally {
        node.position(previous);
        node.scale({ x: previous.scale, y: previous.scale });
        overlay.current!.show();
      }
    },
  }));

  const pointer = (): Point | null => {
    const position = stage.current?.getPointerPosition();
    if (!position) return null;
    return { x: clamp((position.x - view.x) / view.scale / doc.width), y: clamp((position.y - view.y) / view.scale / doc.height) };
  };
  const snapped = (point: Point) => snapping ? snap(doc, point, 12 / view.scale) : point;

  const finishShape = (points: Point[]) => {
    const unique = points.filter((p, i) => i === 0 || distancePx(doc, p, points[i - 1]!) > 2);
    setDraft([]);
    if (tool === 'polygon' && unique.length >= 3) {
      const added = addElement(doc, { type: 'polygon', layerId: activeLayer, name: 'Region', points: unique, style: { fill: brushColour, stroke: '#806641', strokeWidth: 2, opacity: 0.85 } });
      onChange(added.doc);
      onSelect(added.id);
    } else if (tool === 'line' && unique.length >= 2) {
      const added = addElement(doc, { type: 'polyline', kind: 'route', layerId: activeLayer, name: 'Route', points: unique, style: { stroke: brushColour, strokeWidth: 3 } });
      onChange(added.doc);
      onSelect(added.id);
    }
  };

  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDraft([]);
      if (event.key === 'Enter' && draft.length) { event.preventDefault(); finishShape(draft); }
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  });

  const down = (event: KonvaEventObject<PointerEvent>) => {
    const at = pointer();
    if (!at || tool === 'pan' || event.evt.button > 0) return;
    if (tool === 'select') {
      if (event.target === event.target.getStage() || event.target.name() === 'ground') onSelect(null);
      return;
    }
    if (tool === 'measure') { setMeasure([snapped(at), snapped(at)]); drawing.current = true; return; }
    if (tool === 'erase' || layerLocked) return;
    if (tool === 'brush') { drawing.current = true; setDraft([at]); return; }
    if (tool === 'polygon' || tool === 'line') {
      const next = snapped(at);
      const near = (other: Point) => distancePx(doc, other, next) < 10 / view.scale;
      // A second click on the last vertex finishes the shape; clicking the first one closes a region.
      // Distance is checked because Konva's double-click fires for any two quick clicks, wherever they land.
      if (draft.length && near(draft.at(-1)!)) finishShape(draft);
      else if (tool === 'polygon' && draft.length >= 3 && near(draft[0]!)) finishShape(draft);
      else setDraft([...draft, next]);
      return;
    }
    const added = tool === 'point'
      ? addElement(doc, { type: 'point', layerId: activeLayer, name: 'New place', at: snapped(at), style: { fill: INK } })
      : addElement(doc, { type: 'label', layerId: activeLayer, name: 'Place name', text: 'Place name', at: snapped(at), style: { fill: INK, fontSize: 26 } });
    onChange(added.doc);
    onSelect(added.id);
  };

  const move = () => {
    const at = pointer();
    if (!at) return;
    if (tool === 'polygon' || tool === 'line') setCursor(at);
    if (!drawing.current) return;
    if (tool === 'measure') setMeasure((m) => m && [m[0], snapped(at)]);
    if (tool === 'brush') setDraft((points) => points.length < 4000 && distancePx(doc, points.at(-1)!, at) > 5 / view.scale ? [...points, at] : points);
  };

  const up = () => {
    if (!drawing.current) return;
    drawing.current = false;
    if (tool === 'brush') {
      if (draft.length >= 2) onChange(addElement(doc, { type: 'polyline', kind: 'terrain', layerId: activeLayer, name: 'Terrain', points: draft, style: { stroke: brushColour, strokeWidth: 24, opacity: 0.6 } }).doc);
      setDraft([]);
    }
  };

  const dragEnd = (element: MapElement) => (event: KonvaEventObject<DragEvent>) => {
    const node = event.target;
    const dx = node.x() / doc.width;
    const dy = node.y() / doc.height;
    node.position({ x: 0, y: 0 });
    onChange({ ...doc, elements: doc.elements.map((e) => e.id === element.id ? { ...translate(e, dx, dy), updatedAt: new Date().toISOString() } : e) });
  };

  const shape = (element: MapElement) => {
    const s = element.style;
    const name = displayName(element, element.linkedEntryId ? entryNames.get(element.linkedEntryId) : undefined);
    const locked = isLocked(doc, element);
    const highlight = element.id === selected;
    const common = {
      opacity: s.opacity ?? 1,
      draggable: tool === 'select' && !locked,
      onDragEnd: dragEnd(element),
      onDragStart: () => onSelect(element.id),
      onClick: () => { if (tool === 'select') onSelect(element.id); if (tool === 'erase' && !locked) { onChange(removeElement(doc, element.id)); onSelect(null); } },
      onTap: () => { if (tool === 'select') onSelect(element.id); if (tool === 'erase' && !locked) { onChange(removeElement(doc, element.id)); onSelect(null); } },
      listening: tool === 'select' || tool === 'erase',
    };
    const glow = highlight ? { shadowColor: '#b08a50', shadowBlur: 14, shadowOpacity: 1 } : {};
    const serif = { fontFamily: 'Cormorant Garamond', fontStyle: '600' };

    if (element.type === 'polygon' || element.type === 'polyline') {
      return (
        <Group key={element.id} {...common}>
          <Line points={flat(doc, element.points)} closed={element.type === 'polygon'} fill={element.type === 'polygon' ? s.fill ?? '#efe4cb' : undefined}
            stroke={s.stroke ?? INK} strokeWidth={s.strokeWidth ?? 3} hitStrokeWidth={Math.max(12, s.strokeWidth ?? 3)} lineCap="round" lineJoin="round"
            dash={s.dashed ? [(s.strokeWidth ?? 2) * 4, (s.strokeWidth ?? 2) * 3] : undefined} {...glow} />
        </Group>
      );
    }
    const x = element.at.x * doc.width;
    const y = element.at.y * doc.height;
    if (element.type === 'point') {
      return (
        <Group key={element.id} {...common}>
          <Circle x={x} y={y} radius={7} fill={s.fill ?? INK} stroke={PARCHMENT} strokeWidth={2} hitStrokeWidth={14} {...glow} />
          {name ? <Text x={x + 12} y={y - 10} text={name} fontSize={s.fontSize ?? 20} fill={INK} {...serif} /> : null}
        </Group>
      );
    }
    if (element.type === 'label' || element.type === 'annotation') {
      const fontSize = s.fontSize ?? (element.type === 'label' ? 24 : 15);
      return (
        <Group key={element.id} {...common}>
          <Text x={element.type === 'label' ? x - 250 : x} y={y - fontSize} width={element.type === 'label' ? 500 : 280} align={element.type === 'label' ? 'center' : 'left'}
            text={name} fontSize={fontSize} fill={s.fill ?? INK} {...serif} {...glow} />
        </Group>
      );
    }
    if (element.type === 'compass') {
      return (
        <Group key={element.id} {...common}>
          <Shape x={x} y={y} fill={s.fill ?? '#806641'} stroke={s.stroke ?? INK} strokeWidth={1.5} {...glow}
            sceneFunc={(context, node) => {
              const outline = [[0, -48], [9, -9], [48, 0], [9, 9], [0, 48], [-9, 9], [-48, 0], [-9, -9]];
              context.beginPath();
              outline.forEach(([px, py], i) => { if (i) context.lineTo(px!, py!); else context.moveTo(px!, py!); });
              context.closePath();
              context.fillStrokeShape(node);
            }} />
          <Text x={x - 10} y={y - 72} width={20} align="center" text="N" fontSize={20} fill={INK} {...serif} />
        </Group>
      );
    }
    const length = element.length * doc.width;
    return (
      <Group key={element.id} {...common}>
        <Line points={[x, y - 7, x, y + 7, x, y, x + length / 2, y, x + length / 2, y - 5, x + length / 2, y + 5, x + length / 2, y, x + length, y, x + length, y - 7, x + length, y + 7]} stroke={s.stroke ?? INK} strokeWidth={3} hitStrokeWidth={16} {...glow} />
        <Text x={x} y={y - 28} width={length} align="center" text={element.text} fontSize={16} fill={INK} {...serif} />
      </Group>
    );
  };

  const active = doc.elements.find((e) => e.id === selected);
  const handles = tool === 'select' && active && 'points' in active && active.points.length <= 120 && !isLocked(doc, active) ? active : null;

  return (
    <div ref={host} className="relative h-full w-full min-w-0 touch-none overflow-hidden" data-testid="map-canvas" style={{ cursor: tool === 'pan' ? 'grab' : tool === 'select' ? 'default' : 'crosshair' }}>
      <Stage ref={stage} width={size.width} height={size.height} x={view.x} y={view.y} scaleX={view.scale} scaleY={view.scale} draggable={tool === 'pan'}
        onDragEnd={(e) => { if (e.target === e.target.getStage()) setView((v) => ({ ...v, x: e.target.x(), y: e.target.y() })); }}
        onWheel={(e) => { e.evt.preventDefault(); zoomAt(e.evt.deltaY > 0 ? 1 / 1.1 : 1.1, stage.current!.getPointerPosition()!); }}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up}>
        <Layer>
          <Rect name="ground" width={doc.width} height={doc.height} fill={PARCHMENT} stroke="#806641" strokeWidth={2} />
          {image ? <KonvaImage name="ground" image={image} width={doc.width} height={doc.height} crop={coverCrop(image, doc)} /> : null}
          {visibleElements(doc).map(shape)}
        </Layer>
        <Layer ref={overlay}>
          {doc.grid ? (
            <Group listening={false} opacity={0.3}>
              {Array.from({ length: Math.floor(doc.width / 50) }, (_, i) => <Line key={`v${i}`} points={[(i + 1) * 50, 0, (i + 1) * 50, doc.height]} stroke={INK} strokeWidth={0.6} />)}
              {Array.from({ length: Math.floor(doc.height / 50) }, (_, i) => <Line key={`h${i}`} points={[0, (i + 1) * 50, doc.width, (i + 1) * 50]} stroke={INK} strokeWidth={0.6} />)}
            </Group>
          ) : null}
          {draft.length ? (
            <Line listening={false} points={flat(doc, cursor && tool !== 'brush' ? [...draft, cursor] : draft)} stroke={brushColour}
              strokeWidth={tool === 'brush' ? 24 : 3 / view.scale} opacity={tool === 'brush' ? 0.6 : 1} dash={tool === 'brush' ? undefined : [10, 6]} lineCap="round" lineJoin="round" />
          ) : null}
          {draft.length && tool !== 'brush' ? <Circle listening={false} x={draft[0]!.x * doc.width} y={draft[0]!.y * doc.height} radius={6 / view.scale} stroke={INK} strokeWidth={2 / view.scale} /> : null}
          {measure ? (
            <Group listening={false}>
              <Line points={flat(doc, measure)} stroke="#633b43" strokeWidth={2 / view.scale} dash={[8, 5]} />
              <Text x={measure[1].x * doc.width + 8} y={measure[1].y * doc.height + 8} text={measureLabel(doc, measure)} fontSize={15 / view.scale} fill="#633b43" />
            </Group>
          ) : null}
          {handles ? pointsOf(handles).map((point, index) => (
            <Circle key={`${handles.id}-${index}`} x={point.x * doc.width} y={point.y * doc.height} radius={6 / view.scale} fill={PARCHMENT} stroke="#633b43" strokeWidth={2 / view.scale} draggable
              onDragEnd={(e) => {
                e.cancelBubble = true;
                const next = snapped({ x: clamp(e.target.x() / doc.width), y: clamp(e.target.y() / doc.height) });
                onChange(updateElement(doc, handles.id, { points: pointsOf(handles).map((p, i) => i === index ? next : p) } as Partial<MapElement>));
              }} />
          )) : null}
        </Layer>
      </Stage>
    </div>
  );
});

/** Fills the map with the artwork without stretching it. */
function coverCrop(image: HTMLImageElement, doc: MapDocument) {
  const scale = Math.max(doc.width / image.width, doc.height / image.height);
  const width = doc.width / scale;
  const height = doc.height / scale;
  return { x: (image.width - width) / 2, y: (image.height - height) / 2, width, height };
}

/** Uses the map's scale bar, if there is one, to express distances in the author's units. */
function measureLabel(doc: MapDocument, [a, b]: [Point, Point]) {
  const pixels = distancePx(doc, a, b);
  const bar = doc.elements.find((e) => e.type === 'scaleBar');
  const match = bar?.type === 'scaleBar' ? /([\d.]+)\s*(.*)/.exec(bar.text) : null;
  if (bar?.type === 'scaleBar' && match) {
    const value = (pixels / (bar.length * doc.width)) * Number(match[1]);
    return `${value.toFixed(value < 10 ? 1 : 0)} ${match[2]}`;
  }
  return `${Math.round(pixels)} units`;
}
