export type Role = 'protagonist' | 'antagonist' | 'supporting' | 'minor';
export type SceneStatus = 'draft' | 'outline' | 'written' | 'revised';
export type ChapterStatus = 'draft' | 'revision' | 'final';
export type WorldCategory = 'history' | 'geography' | 'flora-fauna' | 'magic' | 'species' | 'economy' | 'customs' | 'religion' | 'technology' | 'languages';
export type PlotPointType = 'inciting-incident' | 'rising-action' | 'climax' | 'falling-action' | 'resolution';
export type MapLayer = 'political' | 'geographic' | 'cultural' | 'maritime';

export interface ChapterVersion {
  id: string;
  content: string;
  wordCount: number;
  createdAt: string;
  label: string;
}

export interface StoryMap {
  id: string;
  name: string;
  canvasJson: string;
  visibleLayers: MapLayer[];
  createdAt: string;
  updatedAt: string;
}

export interface Activity {
  id: string;
  message: string;
  createdAt: string;
}

export interface Character {
  id: string;
  name: string;
  age?: number;
  species: string;
  role: Role;
  traits: string[];
  strengths: string[];
  flaws: string[];
  backstory: string;
  relationships: { characterId: string; type: 'family' | 'friend' | 'enemy' | 'lover' | 'mentor' | 'rival'; description: string }[];
  arc: { start: string; middle: string; end: string };
  imageUrl?: string;
}

export interface Scene {
  id: string;
  title: string;
  description: string;
  chapter: number;
  order: number;
  characters: string[];
  location: string;
  notes: string;
  status: SceneStatus;
}

export interface PlotPoint {
  id: string;
  title: string;
  description: string;
  type: PlotPointType;
  scenes: string[];
}

export interface WorldElement {
  id: string;
  name: string;
  category: WorldCategory;
  description: string;
  details: Record<string, string>;
  relatedElements: string[];
  imageUrl?: string;
}

export interface Chapter {
  id: string;
  number: number;
  title: string;
  content: string;
  wordCount: number;
  status: ChapterStatus;
  scenes: string[];
  lastModified: string;
  versions?: ChapterVersion[];
}

export interface Book {
  id: string;
  title: string;
  genre: string;
  series?: string;
  synopsis: string;
  targetWordCount: number;
  currentWordCount: number;
  characters: Character[];
  scenes: Scene[];
  plotPoints: PlotPoint[];
  worldElements: WorldElement[];
  chapters: Chapter[];
  maps?: StoryMap[];
  activity?: Activity[];
  createdAt: string;
  updatedAt: string;
}
