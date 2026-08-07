import { useMemo, useState } from 'react';
import { useLibrary } from '../state/LibraryContext';
import type { WorldCategory } from '../types';
import { toast } from 'sonner';

const categories = ['history', 'geography', 'flora-fauna', 'magic', 'species', 'economy', 'customs', 'religion', 'technology', 'languages'];

export function WorldPage() {
  const { books, currentBookId, addWorldElement, updateWorldElement, deleteWorldElement } = useLibrary();
  const b = books.find(x => x.id === currentBookId)!;
  const [category, setCategory] = useState(categories[0]);
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const filtered = useMemo(() => b.worldElements.filter(w => w.category === category && (w.name + w.description).toLowerCase().includes(q.toLowerCase())), [b.worldElements, category, q]);
  const active = b.worldElements.find(w => w.id === selected) ?? filtered[0];

  return (
    <div className="page two-col">
      <section>
        <h2>World Builder</h2>
        <div className="grid grid-cols-5">
          {categories.map(c => (
            <button key={c} className="card" onClick={() => setCategory(c)}>
              {c.replace('-', ' ').toUpperCase()} ({b.worldElements.filter(w => w.category === c).length})
            </button>
          ))}
        </div>
        <input placeholder="Search elements in category" value={q} onChange={e => setQ(e.target.value)} />
        <button onClick={() => addWorldElement({
          name: 'New Element',
          category: category as WorldCategory,
          description: '',
          details: {},
          relatedElements: []
        })}>Add Element</button>
        {filtered.map(w => (
          <div className="card" key={w.id} onClick={() => setSelected(w.id)}>
            <h3>{w.name}</h3>
            <p>{w.description.slice(0, 100)}...</p>
            <p>Related: {w.relatedElements.length} elements</p>
          </div>
        ))}
      </section>
      <section>
        {active && (
          <div className="card">
            <input aria-label="World element name" value={active.name} onChange={event => updateWorldElement(active.id, { name: event.target.value })} />
            <p>Category: {active.category.replace('-', ' ').toUpperCase()}</p>
            <p>Description:</p><textarea aria-label="World element description" rows={5} value={active.description} onChange={event => updateWorldElement(active.id, { description: event.target.value })} />
            <p>Details:</p>
            {Object.keys(active.details).length > 0 ? (
              <ul>
                {Object.entries(active.details).map(([k, v]) => (
                  <li key={k}>{k}: {String(v)}</li>
                ))}
              </ul>
            ) : (
              <p>No additional details.</p>
            )}
            <p>Related Elements:</p>
            {active.relatedElements.length > 0 ? (
              <ul>
                {active.relatedElements.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            ) : (
              <p>None</p>
            )}
            <button onClick={() => { if (window.confirm(`Delete ${active.name}?`)) { deleteWorldElement(active.id); setSelected(null); toast.success('World element deleted.'); } }}>Delete Element</button>
          </div>
        )}
      </section>
    </div>
  );
}
