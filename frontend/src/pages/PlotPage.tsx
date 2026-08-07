import { useState } from 'react';
import { useLibrary } from '../state/LibraryContext';
import { toast } from 'sonner';

export function PlotPage() {
  const { books, currentBookId, addScene, updateScene, deleteScene } = useLibrary();
  const b = books.find(x => x.id === currentBookId)!;
  const [mode, setMode] = useState<'cards' | 'timeline'>('cards');
  const [selected, setSelected] = useState<string | null>(null);
  const grouped = new Map<number, typeof b.scenes>();
  b.scenes.forEach(s => { const arr = grouped.get(s.chapter) ?? []; arr.push(s); grouped.set(s.chapter, arr); });
  const active = b.scenes.find(s => s.id === selected) ?? b.scenes[0];

  return (
    <div className="page two-col">
      <section>
        <h2>Plot Planner</h2>
        <button onClick={() => setMode(mode === 'cards' ? 'timeline' : 'cards')}>Toggle: {mode}</button>
        <button onClick={() => addScene({
          title: 'New Scene',
          description: '',
          chapter: 1,
          order: b.scenes.length + 1,
          characters: [],
          location: '',
          notes: '',
          status: 'draft'
        })}>Add Scene</button>
        <div className="card">
          <h4>Story Structure Guide</h4>
          <ul>
            <li>Setup (0-15%): Introduce world, characters, initial conflict</li>
            <li>Inciting Incident (15%): Catalyst that changes everything</li>
            <li>Rising Action (30-50%): Build tension, develop subplots</li>
            <li>Midpoint (50%): Major turning point</li>
            <li>Rising Action (50-80%): Intensify stakes</li>
            <li>Climax (80%): Peak confrontation</li>
            <li>Resolution (95-100%): Wrap up loose ends</li>
          </ul>
        </div>
        {mode === 'cards' ? (
          Array.from(grouped.entries()).map(([ch, sc]) => (
            <div key={ch}>
              <h3>Chapter {ch}</h3>
              {sc.map(s => (
                <div className="card" key={s.id} onClick={() => setSelected(s.id)}>
                  <strong>{s.title}</strong>
                  <p><span className={`badge ${s.status === 'draft' ? 'badge' : s.status === 'outline' ? 'badge-primary' : s.status === 'written' ? 'badge-sage' : 'badge-wine'}`}>{s.status}</span></p>
                  <p>{s.description.slice(0, 100)}...</p>
                  <p>Location: {s.location || 'Not set'}</p>
                  <p>Characters: {s.characters.length}</p>
                </div>
              ))}
            </div>
          ))
        ) : (
          <div className="card plot-timeline">
            <h4>Timeline View</h4>
            <div className="timeline-track" aria-label="Scene timeline">
              {[...b.scenes].sort((left, right) => left.chapter - right.chapter || left.order - right.order).map((scene, index) => (
                <button key={scene.id} className={selected === scene.id ? 'timeline-node active' : 'timeline-node'} onClick={() => setSelected(scene.id)} style={{ left: `${b.scenes.length > 1 ? (index / (b.scenes.length - 1)) * 86 + 7 : 50}%` }} title={scene.title}>
                  <span />{scene.title}
                </button>
              ))}
            </div>
            <p>Scenes are ordered by chapter and scene order. Select a marker to edit its details.</p>
          </div>
        )}
      </section>
      <section>
        {active && (
          <div className="card">
            <input aria-label="Scene title" value={active.title} onChange={event => updateScene(active.id, { title: event.target.value })} />
            <p>Chapter {active.chapter} | Order {active.order} | <span className={`badge ${active.status === 'draft' ? 'badge' : active.status === 'outline' ? 'badge-primary' : active.status === 'written' ? 'badge-sage' : 'badge-wine'}`}>{active.status}</span></p>
            <p>Description:</p><textarea aria-label="Scene description" rows={4} value={active.description} onChange={event => updateScene(active.id, { description: event.target.value })} />
            <p>Location: <input aria-label="Scene location" value={active.location} onChange={event => updateScene(active.id, { location: event.target.value })} /></p>
            <p>Characters: {active.characters.join(', ') || 'None'}</p>
            <p>Notes:</p><textarea aria-label="Scene notes" rows={3} value={active.notes} onChange={event => updateScene(active.id, { notes: event.target.value })} />
            <button onClick={() => { if (window.confirm(`Delete ${active.title}?`)) { deleteScene(active.id); setSelected(null); toast.success('Scene deleted.'); } }}>Delete Scene</button>
          </div>
        )}
      </section>
    </div>
  );
}
