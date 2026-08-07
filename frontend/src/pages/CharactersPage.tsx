import { useMemo, useState } from 'react';
import { useLibrary } from '../state/LibraryContext';
import { toast } from 'sonner';
import type { Role } from '../types';

export function CharactersPage() {
  const { books, currentBookId, addCharacter, updateCharacter, deleteCharacter } = useLibrary();
  const b = books.find(x => x.id === currentBookId)!;
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const filtered = useMemo(() => b.characters.filter(c => c.name.toLowerCase().includes(q.toLowerCase())), [b.characters, q]);
  const active = b.characters.find(c => c.id === selected) ?? filtered[0];

  const getRoleColor = (role: Role) => {
    switch (role) {
      case 'protagonist': return 'badge-primary';
      case 'antagonist': return 'badge-wine';
      case 'supporting': return 'badge-sage';
      case 'minor': return 'badge';
    }
  };

  return (
    <div className="page two-col">
      <section>
        <h2>Characters</h2>
        <input placeholder="Search characters" value={q} onChange={e => setQ(e.target.value)} />
        <button onClick={() => addCharacter({
          name: 'New Character',
          species: 'Human',
          role: 'supporting' as Role,
          traits: [],
          strengths: [],
          flaws: [],
          backstory: '',
          arc: { start: '', middle: '', end: '' },
          relationships: []
        })}>Add Character</button>
        {filtered.map(c => (
          <div className="card" key={c.id} onClick={() => setSelected(c.id)}>
            <strong>{c.name}</strong>
            <p><span className={`badge ${getRoleColor(c.role)}`}>{c.role}</span> {c.species}</p>
            <p>Traits: {c.traits.length}</p>
          </div>
        ))}
      </section>
      <section>
        {active && (
          <div className="card">
            <input aria-label="Character name" value={active.name} onChange={event => updateCharacter(active.id, { name: event.target.value })} />
            <p><input aria-label="Character species" value={active.species} onChange={event => updateCharacter(active.id, { species: event.target.value })} /> <select aria-label="Character role" value={active.role} onChange={event => updateCharacter(active.id, { role: event.target.value as Role })}>{(['protagonist', 'antagonist', 'supporting', 'minor'] as Role[]).map(role => <option key={role}>{role}</option>)}</select></p>
            <p>Age: <input aria-label="Character age" type="number" value={active.age ?? ''} onChange={event => updateCharacter(active.id, { age: event.target.value ? Number(event.target.value) : undefined })} /></p>
            <p>Traits: <input aria-label="Character traits" value={active.traits.join(', ')} onChange={event => updateCharacter(active.id, { traits: event.target.value.split(',').map(item => item.trim()).filter(Boolean) })} /></p>
            <p>Strengths: {active.strengths.join(', ') || 'None'}</p>
            <p>Flaws: {active.flaws.join(', ') || 'None'}</p>
            <p>Backstory:</p><textarea aria-label="Character backstory" rows={5} value={active.backstory} onChange={event => updateCharacter(active.id, { backstory: event.target.value })} />
            <p>Character Arc:</p>
            <ul>
              <li>Start: {active.arc.start || 'Not defined'}</li>
              <li>Middle: {active.arc.middle || 'Not defined'}</li>
              <li>End: {active.arc.end || 'Not defined'}</li>
            </ul>
            <p>Relationships:</p>
            {active.relationships.length > 0 ? (
              <ul>
                {active.relationships.map((r, i) => (
                  <li key={i}>{r.type}: {r.description}</li>
                ))}
              </ul>
            ) : (
              <p>None</p>
            )}
            <button onClick={() => { if (window.confirm(`Delete ${active.name}?`)) { deleteCharacter(active.id); setSelected(null); toast.success('Character deleted.'); } }}>Delete Character</button>
          </div>
        )}
      </section>
    </div>
  );
}
