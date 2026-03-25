import { useMemo, useState } from 'react';
import { useLibrary } from '../state/LibraryContext';
import type { Role } from '../types';

export function CharactersPage(){
  const { books, currentBookId, addCharacter } = useLibrary();
  const b = books.find(x=>x.id===currentBookId)!;
  const [q,setQ]=useState(''); const [selected,setSelected]=useState<string | null>(null);
  const filtered = useMemo(()=>b.characters.filter(c=>c.name.toLowerCase().includes(q.toLowerCase())),[b.characters,q]);
  const active = b.characters.find(c=>c.id===selected) ?? filtered[0];
  return <div className='page two-col'><section><h2>Characters</h2><input placeholder='Search character' value={q} onChange={e=>setQ(e.target.value)} />
  <button onClick={()=>addCharacter({name:'New Character',species:'Human',role:'supporting' as Role,traits:['curious'],strengths:['resilient'],flaws:['impulsive'],backstory:'',arc:{start:'',middle:'',end:''},relationships:[]})}>Add Character</button>
  {filtered.map(c=><div className='card' key={c.id} onClick={()=>setSelected(c.id)}><strong>{c.name}</strong><p>{c.species} - {c.role}</p></div>)}
  </section><section>{active && <div className='card'><h3>{active.name}</h3><p>{active.species} | {active.role}</p><p>Traits: {active.traits.join(', ')}</p><p>Strengths: {active.strengths.join(', ')}</p><p>Flaws: {active.flaws.join(', ')}</p><p>{active.backstory || 'No backstory yet.'}</p><p>Arc: {active.arc.start} {'->'} {active.arc.middle} {'->'} {active.arc.end}</p></div>}</section></div>;
}
