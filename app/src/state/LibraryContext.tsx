import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { v4 as uuid } from 'uuid';
import type { Book, Chapter, Character, Scene, WorldElement } from '../types';

type Ctx = {
  books: Book[]; currentBookId: string | null;
  setCurrentBookId: (id: string | null) => void;
  createBook: (p: {title:string; genre:string; synopsis:string}) => void;
  updateBook: (id: string, patch: Partial<Book>) => void;
  deleteBook: (id:string) => void;
  duplicateBook: (id:string) => void;
  addCharacter: (c: Omit<Character, 'id'>) => void;
  addScene: (s: Omit<Scene, 'id'>) => void;
  addWorldElement: (w: Omit<WorldElement, 'id'>) => void;
  addChapter: (c: Omit<Chapter, 'id'|'lastModified'|'wordCount'|'content'>) => void;
  updateChapterContent: (id:string, content:string) => void;
};
const LibraryContext = createContext<Ctx | null>(null);
const KEY = 'lorekeeper.v1';

function wc(s:string){return s.trim()?s.trim().split(/\s+/).length:0;}
function copyBook(book: Book): Book {
  const idMap = new Map<string,string>();
  const next = (id:string)=>{ if(!idMap.has(id)) idMap.set(id, uuid()); return idMap.get(id)!; };
  return {
    ...book,
    id: uuid(),
    title: `${book.title} (Copy)`,
    characters: book.characters.map(c=>({ ...c, id: next(c.id), relationships: c.relationships.map(r=>({ ...r, characterId: idMap.get(r.characterId) ?? r.characterId })) })),
    scenes: book.scenes.map(s=>({ ...s, id: next(s.id), characters: s.characters.map(cid=>idMap.get(cid) ?? cid) })),
    worldElements: book.worldElements.map(w=>({ ...w, id: next(w.id), relatedElements: w.relatedElements.map(eid=>idMap.get(eid) ?? eid) })),
    chapters: book.chapters.map(ch=>({ ...ch, id: next(ch.id), scenes: ch.scenes.map(sid=>idMap.get(sid) ?? sid) })),
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  };
}

export function LibraryProvider({children}:{children:React.ReactNode}){
  const [books,setBooks]=useState<Book[]>([]);
  const [currentBookId,setCurrentBookId]=useState<string|null>(null);

  useEffect(()=>{ const raw=localStorage.getItem(KEY); if(raw){ const d=JSON.parse(raw) as {books:Book[];currentBookId:string|null}; setBooks(d.books||[]); setCurrentBookId(d.currentBookId||null);} },[]);
  useEffect(()=>{ localStorage.setItem(KEY, JSON.stringify({books,currentBookId})); },[books,currentBookId]);

  const patchBook=(id:string, fn:(b:Book)=>Book)=>setBooks(prev=>prev.map(b=>b.id===id?fn({...b,updatedAt:new Date().toISOString()}):b));
  const current = useMemo(()=>books.find(b=>b.id===currentBookId) ?? null,[books,currentBookId]);

  const value:Ctx = {
    books, currentBookId, setCurrentBookId,
    createBook: ({title,genre,synopsis})=>{
      const b:Book={id:uuid(),title,genre,synopsis,targetWordCount:80000,characters:[],scenes:[],worldElements:[],chapters:[],createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};
      setBooks(p=>[b,...p]); setCurrentBookId(b.id);
    },
    updateBook: (id,patch)=>patchBook(id,b=>({...b,...patch})),
    deleteBook: (id)=>{ setBooks(p=>p.filter(b=>b.id!==id)); if(currentBookId===id) setCurrentBookId(null);},
    duplicateBook: (id)=>setBooks(p=>{ const b=p.find(x=>x.id===id); if(!b) return p; return [copyBook(b),...p]; }),
    addCharacter: (c)=>{ if(!current) return; patchBook(current.id,b=>({...b, characters:[{...c,id:uuid()},...b.characters]})); },
    addScene: (s)=>{ if(!current) return; patchBook(current.id,b=>({...b, scenes:[{...s,id:uuid()},...b.scenes]})); },
    addWorldElement: (w)=>{ if(!current) return; patchBook(current.id,b=>({...b, worldElements:[{...w,id:uuid()},...b.worldElements]})); },
    addChapter: (c)=>{ if(!current) return; const content=''; patchBook(current.id,b=>({...b, chapters:[{...c,id:uuid(),content,wordCount:0,lastModified:new Date().toISOString()},...b.chapters]})); },
    updateChapterContent: (id,content)=>{ if(!current) return; patchBook(current.id,b=>{ const chapters=b.chapters.map(ch=>ch.id===id?{...ch,content,wordCount:wc(content),lastModified:new Date().toISOString()}:ch); return {...b, chapters}; }); },
  };
  return <LibraryContext.Provider value={value}>{children}</LibraryContext.Provider>;
}
export function useLibrary(){ const ctx=useContext(LibraryContext); if(!ctx) throw new Error('useLibrary must be used within provider'); return ctx; }
