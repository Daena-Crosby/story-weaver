import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLibrary } from '../state/LibraryContext';

const genres = ['Fantasy','Science Fiction','Mystery','Thriller','Romance','Historical Fiction','Horror','Literary Fiction','Young Adult','Adventure','Other'];

export function LibraryPage(){
  const { books, createBook, setCurrentBookId, deleteBook, duplicateBook } = useLibrary();
  const [q,setQ]=useState(''); const [genre,setGenre]=useState('All Genres'); const [title,setTitle]=useState(''); const [bookGenre,setBookGenre]=useState('Fantasy'); const [synopsis,setSynopsis]=useState('');
  const nav=useNavigate();
  const shown = useMemo(()=>books.filter(b=>{
    const hay = `${b.title} ${b.synopsis} ${b.genre} ${b.characters.map(c=>c.name).join(' ')} ${b.worldElements.map(w=>w.name).join(' ')}`.toLowerCase();
    const matchesQ=hay.includes(q.toLowerCase()); const matchesG=genre==='All Genres'||b.genre===genre; return matchesQ&&matchesG;
  }),[books,q,genre]);
  return <div className='page'><h2>Library</h2>
    <div className='toolbar'>
      <input placeholder='Search books, characters, world...' value={q} onChange={e=>setQ(e.target.value)} />
      <select value={genre} onChange={e=>setGenre(e.target.value)}><option>All Genres</option>{[...new Set(books.map(b=>b.genre)),...genres].filter((v,i,a)=>a.indexOf(v)===i).map(g=><option key={g}>{g}</option>)}</select>
    </div>
    <div className='new-book'>
      <input placeholder='Book title' value={title} onChange={e=>setTitle(e.target.value)} />
      <select value={bookGenre} onChange={e=>setBookGenre(e.target.value)}>{genres.map(g=><option key={g}>{g}</option>)}</select>
      <input placeholder='Synopsis' value={synopsis} onChange={e=>setSynopsis(e.target.value)} />
      <button onClick={()=>{ if(!title.trim()) return; createBook({title:title.trim(),genre:bookGenre,synopsis}); setTitle(''); setSynopsis(''); nav('/dashboard'); }}>New Book</button>
    </div>
    <div className='grid'>{shown.map(b=><article className='card' key={b.id}><h3>{b.title}</h3><p>{b.genre}</p><p>{b.synopsis}</p><p>{b.characters.length} chars, {b.chapters.length} chapters, {b.worldElements.length} world</p><button onClick={()=>{setCurrentBookId(b.id); nav('/dashboard');}}>Open</button><button onClick={()=>duplicateBook(b.id)}>Duplicate</button><button onClick={()=>deleteBook(b.id)}>Delete</button></article>)}</div>
  </div>;
}
