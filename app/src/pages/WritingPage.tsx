import { useMemo, useState } from 'react';
import { useLibrary } from '../state/LibraryContext';

export function WritingPage(){
  const { books, currentBookId, addChapter, updateChapterContent } = useLibrary();
  const b = books.find(x=>x.id===currentBookId)!;
  const [active,setActive]=useState<string | null>(b.chapters[0]?.id ?? null);
  const chapter = b.chapters.find(c=>c.id===active) ?? b.chapters[0];
  const total = useMemo(()=>b.chapters.reduce((s,ch)=>s+ch.wordCount,0),[b.chapters]);
  return <div className='page two-col'><section><h2>Writing</h2><button onClick={()=>addChapter({number:b.chapters.length+1,title:`Chapter ${b.chapters.length + 1}`,status:'draft',scenes:[]})}>Add Chapter</button>
  {b.chapters.map(ch=><div key={ch.id} className='card' onClick={()=>setActive(ch.id)}><strong>{ch.number}. {ch.title}</strong><p>{ch.wordCount} words | {ch.status}</p></div>)}
  </section><section>{chapter ? <div><h3>{chapter.number}. {chapter.title}</h3><textarea value={chapter.content} onChange={e=>updateChapterContent(chapter.id,e.target.value)} rows={18} /><p>Chapter words: {chapter.wordCount}</p><p>Total words: {total}</p></div> : <p>No chapters yet.</p>}</section></div>;
}
