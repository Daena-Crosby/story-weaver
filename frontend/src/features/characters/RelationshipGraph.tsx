// SVG relationship map. Every edge is also listed as text in the dossier, which is the accessible view.
import type { Tables } from '../../types/database';

export function RelationshipGraph({ characters, relationships, selectedId, onSelect }: {
  characters: Tables<'characters'>[]; relationships: Tables<'character_relationships'>[]; selectedId?: string; onSelect: (id: string) => void;
}) {
  const linked = new Set(relationships.flatMap((r) => [r.source_character_id, r.target_character_id]));
  if (selectedId) linked.add(selectedId);
  const nodes = characters.filter((c) => linked.has(c.id));
  if (!relationships.length) return <p className="text-sm text-muted">No relationships have been recorded yet.</p>;

  const size = 640;
  const centre = size / 2;
  const radius = nodes.length <= 2 ? 160 : 230;
  const position = new Map(nodes.map((node, i) => {
    const angle = (i / nodes.length) * Math.PI * 2 - Math.PI / 2;
    return [node.id, { x: centre + radius * Math.cos(angle), y: centre + radius * Math.sin(angle) }];
  }));
  const seen = new Map<string, number>();

  return (
    <svg viewBox={`0 0 ${size} ${size}`} className="mx-auto block w-full max-w-2xl" role="group" aria-label={`Relationship map of ${nodes.length} characters`}>
      <defs>
        <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="var(--brass)" /></marker>
      </defs>
      {relationships.map((relation) => {
        const a = position.get(relation.source_character_id);
        const b = position.get(relation.target_character_id);
        if (!a || !b) return null;
        const pair = [relation.source_character_id, relation.target_character_id].sort().join();
        const index = seen.get(pair) ?? 0;
        seen.set(pair, index + 1);
        const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const bend = (index ? (index % 2 ? 1 : -1) * Math.ceil(index / 2) * 46 : 0) * (relation.source_character_id < relation.target_character_id ? 1 : -1);
        const control = { x: (a.x + b.x) / 2 - ((b.y - a.y) / length) * bend, y: (a.y + b.y) / 2 + ((b.x - a.x) / length) * bend };
        const trim = (from: { x: number; y: number }) => {
          const d = Math.hypot(control.x - from.x, control.y - from.y) || 1;
          return { x: from.x + ((control.x - from.x) / d) * 30, y: from.y + ((control.y - from.y) / d) * 30 };
        };
        const start = trim(a);
        const end = trim(b);
        const emphasised = !selectedId || relation.source_character_id === selectedId || relation.target_character_id === selectedId;
        return (
          <g key={relation.id} opacity={emphasised ? 1 : 0.25}>
            <path d={`M${start.x} ${start.y}Q${control.x} ${control.y} ${end.x} ${end.y}`} fill="none" stroke="var(--brass)" strokeWidth="1.3"
              markerEnd={relation.directionality === 'directed' ? 'url(#arrow)' : undefined} />
            <text x={(start.x + 2 * control.x + end.x) / 4} y={(start.y + 2 * control.y + end.y) / 4} textAnchor="middle" fontSize="13" fill="var(--text)" stroke="var(--surface)" strokeWidth="5" paintOrder="stroke">{relation.relationship_type}</text>
          </g>
        );
      })}
      {nodes.map((node) => {
        const at = position.get(node.id)!;
        return (
          <g key={node.id} role="button" tabIndex={0} aria-label={`Open ${node.name}`} className="cursor-pointer" onClick={() => onSelect(node.id)}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(node.id); } }}>
            <circle cx={at.x} cy={at.y} r="27" fill="var(--raised)" stroke="var(--brass)" strokeWidth={node.id === selectedId ? 3 : 1} />
            <text x={at.x} y={at.y + 7} textAnchor="middle" fontFamily="Cormorant Garamond, serif" fontSize="22" fill="var(--text)">{node.name.slice(0, 1).toUpperCase()}</text>
            <text x={at.x} y={at.y + 46} textAnchor="middle" fontSize="13" fill="var(--text)" stroke="var(--surface)" strokeWidth="4" paintOrder="stroke">{node.name.length > 22 ? `${node.name.slice(0, 21)}…` : node.name}</text>
          </g>
        );
      })}
    </svg>
  );
}
