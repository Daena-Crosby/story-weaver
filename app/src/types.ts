export type Role = 'protagonist' | 'antagonist' | 'supporting' | 'minor';
export type SceneStatus = 'draft' | 'outline' | 'written' | 'revised';
export type ChapterStatus = 'draft' | 'revision' | 'final';

export interface Character {
  id: string; name: string; age?: number; species: string; role: Role;
  traits: string[]; strengths: string[]; flaws: string[]; backstory: string;
  arc: { start: string; middle: string; end: string };
  relationships: { characterId: string; type: string; description: string }[];
}
export interface Scene { id:string; title:string; description:string; chapter:number; order:number; characters:string[]; location:string; notes:string; status:SceneStatus }
export interface WorldElement { id:string; name:string; category:string; description:string; details:Record<string,string>; relatedElements:string[] }
export interface Chapter { id:string; number:number; title:string; content:string; wordCount:number; status:ChapterStatus; scenes:string[]; lastModified:string }
export interface Book {
  id: string; title: string; genre: string; synopsis: string; targetWordCount: number;
  characters: Character[]; scenes: Scene[]; worldElements: WorldElement[]; chapters: Chapter[];
  createdAt: string; updatedAt: string;
}
