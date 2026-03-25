import { useState } from 'react';
import { useLibrary } from '../state/LibraryContext';

export function PlotPage(){
  const { books, currentBookId, addScene } = useLibrary();
  const b = books.find(x=>x.id===currentBookId)!;
  const [mode,setMode]=useState<'cards'|'timeline'>('cards');
  const grouped = new Map<number, typeof b.scenes>();
  b.scenes.forEach(s=>{ const arr=grouped.get(s.chapter) ?? []; arr.push(s); grouped.set(s.chapter,arr); });
  return <div className='page'><h2>Plot Planner</h2><button onClick={()=>setMode(mode==='cards'?'timeline':'cards')}>Toggle: {mode}</button>
    <button onClick={()=>addScene({title:'New Scene',description:'',chapter:1,order:b.scenes.length+1,characters:[],location:'',notes:'',status:'draft'})}>Add Scene</button>
    <div className='card'>Setup 0% | Inciting 15% | Rising 30% | Midpoint 50% | Rising 65% | Climax 80% | Resolution 95%</div>
    {mode==='cards' ? Array.from(grouped.entries()).map(([ch,sc])=><div key={ch}><h3>Chapter {ch}</h3>{sc.map(s=><div className='card' key={s.id}><strong>{s.title}</strong><p>{s.status}</p><p>{s.description}</p><p>{s.location}</p><p>Characters: {s.characters.length}</p></div>)}</div>) : <div className='card'>Timeline view placeholder with story beats overlay.</div>}
  </div>;
}
