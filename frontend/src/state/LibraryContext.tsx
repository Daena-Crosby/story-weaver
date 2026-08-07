import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { Book, Chapter, Character, Scene, StoryMap, WorldElement } from '../types';

type Ctx = {
  books: Book[];
  currentBookId: string | null;
  setCurrentBookId: (id: string | null) => void;
  createBook: (p: { title: string; genre: string; synopsis: string }) => void;
  updateBook: (id: string, patch: Partial<Book>) => void;
  deleteBook: (id: string) => void;
  duplicateBook: (id: string) => void;
  addCharacter: (c: Omit<Character, 'id'>) => void;
  updateCharacter: (id: string, patch: Partial<Character>) => void;
  deleteCharacter: (id: string) => void;
  addScene: (s: Omit<Scene, 'id'>) => void;
  updateScene: (id: string, patch: Partial<Scene>) => void;
  deleteScene: (id: string) => void;
  addWorldElement: (w: Omit<WorldElement, 'id'>) => void;
  updateWorldElement: (id: string, patch: Partial<WorldElement>) => void;
  deleteWorldElement: (id: string) => void;
  addChapter: (c: Omit<Chapter, 'id' | 'lastModified' | 'wordCount' | 'content'>) => void;
  updateChapterContent: (id: string, content: string) => void;
  saveChapterVersion: (id: string, label?: string) => void;
  saveMap: (map: Omit<StoryMap, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }) => void;
};

const LibraryContext = createContext<Ctx | null>(null);
const KEY = 'story-weavers.v1';
const createId = () => crypto.randomUUID();

function wc(s: string) {
  const text = s.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').trim();
  return text ? text.split(/\s+/).length : 0;
}

function withActivity(book: Book, message: string): Book {
  return {
    ...book,
    activity: [{ id: createId(), message, createdAt: new Date().toISOString() }, ...(book.activity ?? [])].slice(0, 30),
  };
}

function copyBook(book: Book): Book {
  const idMap = new Map<string, string>();
  const next = (id: string) => { if (!idMap.has(id)) idMap.set(id, createId()); return idMap.get(id)!; };
  return {
    ...book,
    id: createId(),
    title: `${book.title} (Copy)`,
    characters: book.characters.map(c => ({ ...c, id: next(c.id), relationships: c.relationships.map(r => ({ ...r, characterId: idMap.get(r.characterId) ?? r.characterId })) })),
    scenes: book.scenes.map(s => ({ ...s, id: next(s.id), characters: s.characters.map(cid => idMap.get(cid) ?? cid) })),
    plotPoints: book.plotPoints.map(p => ({ ...p, id: next(p.id), scenes: p.scenes.map(sid => idMap.get(sid) ?? sid) })),
    worldElements: book.worldElements.map(w => ({ ...w, id: next(w.id), relatedElements: w.relatedElements.map(eid => idMap.get(eid) ?? eid) })),
    chapters: book.chapters.map(ch => ({ ...ch, id: next(ch.id), scenes: ch.scenes.map(sid => idMap.get(sid) ?? sid) })),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export function LibraryProvider({ children }: { children: React.ReactNode }) {
  const [books, setBooks] = useState<Book[]>([]);
  const [currentBookId, setCurrentBookId] = useState<string | null>(null);

  useEffect(() => {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const d = JSON.parse(raw) as { books: Book[]; currentBookId: string | null };
      setBooks(d.books || []);
      setCurrentBookId(d.currentBookId || null);
    }
  }, []);
  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify({ books, currentBookId }));
  }, [books, currentBookId]);

  const patchBook = (id: string, fn: (b: Book) => Book) => setBooks(prev => prev.map(b => b.id === id ? fn({ ...b, updatedAt: new Date().toISOString() }) : b));
  const current = useMemo(() => books.find(b => b.id === currentBookId) ?? null, [books, currentBookId]);

  const value: Ctx = {
    books,
    currentBookId,
    setCurrentBookId,
    createBook: ({ title, genre, synopsis }) => {
      const b: Book = {
        id: createId(),
        title,
        genre,
        synopsis,
        targetWordCount: 80000,
        currentWordCount: 0,
        characters: [],
        scenes: [],
        plotPoints: [],
        worldElements: [],
        chapters: [],
        maps: [],
        activity: [{ id: createId(), message: 'Created this book', createdAt: new Date().toISOString() }],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      setBooks(p => [b, ...p]);
      setCurrentBookId(b.id);
    },
    updateBook: (id, patch) => patchBook(id, b => ({ ...b, ...patch })),
    deleteBook: (id) => {
      setBooks(p => p.filter(b => b.id !== id));
      if (currentBookId === id) setCurrentBookId(null);
    },
    duplicateBook: (id) => setBooks(p => {
      const b = p.find(x => x.id === id);
      if (!b) return p;
      return [copyBook(b), ...p];
    }),
    addCharacter: (c) => {
      if (!current) return;
      patchBook(current.id, b => withActivity({ ...b, characters: [{ ...c, id: createId() }, ...b.characters] }, `Added character ${c.name}`));
    },
    updateCharacter: (id, patch) => {
      if (!current) return;
      patchBook(current.id, b => ({ ...b, characters: b.characters.map(c => c.id === id ? { ...c, ...patch } : c) }));
    },
    deleteCharacter: (id) => {
      if (!current) return;
      patchBook(current.id, b => ({ ...b, characters: b.characters.filter(c => c.id !== id) }));
    },
    addScene: (s) => {
      if (!current) return;
      patchBook(current.id, b => withActivity({ ...b, scenes: [{ ...s, id: createId() }, ...b.scenes] }, `Added scene ${s.title}`));
    },
    updateScene: (id, patch) => {
      if (!current) return;
      patchBook(current.id, b => ({ ...b, scenes: b.scenes.map(s => s.id === id ? { ...s, ...patch } : s) }));
    },
    deleteScene: (id) => {
      if (!current) return;
      patchBook(current.id, b => ({ ...b, scenes: b.scenes.filter(s => s.id !== id) }));
    },
    addWorldElement: (w) => {
      if (!current) return;
      patchBook(current.id, b => withActivity({ ...b, worldElements: [{ ...w, id: createId() }, ...b.worldElements] }, `Added world element ${w.name}`));
    },
    updateWorldElement: (id, patch) => {
      if (!current) return;
      patchBook(current.id, b => ({ ...b, worldElements: b.worldElements.map(w => w.id === id ? { ...w, ...patch } : w) }));
    },
    deleteWorldElement: (id) => {
      if (!current) return;
      patchBook(current.id, b => ({ ...b, worldElements: b.worldElements.filter(w => w.id !== id) }));
    },
    addChapter: (c) => {
      if (!current) return;
      const content = '';
      patchBook(current.id, b => ({
        ...b,
        chapters: [{ ...c, id: createId(), content, wordCount: 0, lastModified: new Date().toISOString(), versions: [] }, ...b.chapters]
      }));
    },
    updateChapterContent: (id, content) => {
      if (!current) return;
      patchBook(current.id, b => {
        const chapters = b.chapters.map(ch => ch.id === id ? { ...ch, content, wordCount: wc(content), lastModified: new Date().toISOString() } : ch);
        const currentWordCount = chapters.reduce((sum, ch) => sum + ch.wordCount, 0);
        return { ...b, chapters, currentWordCount };
      });
    },
    saveChapterVersion: (id, label) => {
      if (!current) return;
      patchBook(current.id, b => {
        const chapter = b.chapters.find(ch => ch.id === id);
        if (!chapter) return b;
        const version = { id: createId(), content: chapter.content, wordCount: chapter.wordCount, createdAt: new Date().toISOString(), label: label ?? `Snapshot ${new Date().toLocaleString()}` };
        return withActivity({ ...b, chapters: b.chapters.map(ch => ch.id === id ? { ...ch, versions: [version, ...(ch.versions ?? [])].slice(0, 25) } : ch) }, `Saved a version of ${chapter.title}`);
      });
    },
    saveMap: (map) => {
      if (!current) return;
      patchBook(current.id, b => {
        const now = new Date().toISOString();
        const nextMap: StoryMap = { ...map, id: map.id ?? createId(), createdAt: map.id ? b.maps?.find(item => item.id === map.id)?.createdAt ?? now : now, updatedAt: now };
        const maps = b.maps ?? [];
        return withActivity({ ...b, maps: maps.some(item => item.id === nextMap.id) ? maps.map(item => item.id === nextMap.id ? nextMap : item) : [nextMap, ...maps] }, `Saved map ${nextMap.name}`);
      });
    },
  };

  return <LibraryContext.Provider value={value}>{children}</LibraryContext.Provider>;
}

export function useLibrary() {
  const ctx = useContext(LibraryContext);
  if (!ctx) throw new Error('useLibrary must be used within provider');
  return ctx;
}
