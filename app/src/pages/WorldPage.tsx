import { useMemo, useState } from 'react';
import { useLibrary } from '../state/LibraryContext';

const categories = ['history','geography','flora-fauna','magic','species','economy','customs','religion','technology','languages'];

export function WorldPage(){
  const { books, currentBookId, addWorldElement } = useLibrary();
  const b = books.find(x=>x.id===currentBookId)!;
  const [category,setCategory]=useState(categories[0]); const [q,setQ]=useState('');
  const filtered = useMemo(()=>b.worldElements.filter(w=>w.category===category && (w.name+w.description).toLowerCase().includes(q.toLowerCase())),[b.worldElements,category,q]);
  return <div className='page'><h2>World Builder</h2><div className='grid'>{categories.map(c=><button key={c} className='card' onClick={()=>setCategory(c)}>{c} ({b.worldElements.filter(w=>w.category===c).length})</button>)}</div>
  <input placeholder='Search elements in category' value={q} onChange={e=>setQ(e.target.value)} />
  <button onClick={()=>addWorldElement({name:'New Element',category,description:'',details:{},relatedElements:[]})}>Add Element</button>
  {filtered.map(w=><div className='card' key={w.id}><h3>{w.name}</h3><p>{w.description}</p><small>{JSON.stringify(w.details)}</small></div>)}
  </div>;
}
