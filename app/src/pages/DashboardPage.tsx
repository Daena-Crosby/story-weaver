import { useNavigate } from 'react-router-dom';
import { useLibrary } from '../state/LibraryContext';

export function DashboardPage(){
  const { books, currentBookId } = useLibrary();
  const b = books.find(x=>x.id===currentBookId)!;
  const totalWords = b.chapters.reduce((sum,ch)=>sum+ch.wordCount,0);
  const progress = Math.min(100, Math.round((totalWords / Math.max(1,b.targetWordCount))*100));
  const nav = useNavigate();
  return <div className='page'><h2>{b.title} Dashboard</h2>
    <div className='card'><h3>Writing Progress</h3><p>{totalWords} / {b.targetWordCount}</p><progress value={progress} max={100} /><p>{progress}%</p></div>
    <div className='grid'>
      <button className='card' onClick={()=>nav('/characters')}>Characters: {b.characters.length}</button>
      <button className='card' onClick={()=>nav('/plot')}>Scenes: {b.scenes.length}</button>
      <button className='card' onClick={()=>nav('/world')}>World Elements: {b.worldElements.length}</button>
      <button className='card' onClick={()=>nav('/writing')}>Chapters: {b.chapters.length}</button>
    </div>
  </div>;
}
