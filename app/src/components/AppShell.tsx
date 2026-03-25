import { NavLink, Navigate, Outlet, useLocation } from 'react-router-dom';
import { useLibrary } from '../state/LibraryContext';

export function AppShell(){
  const { books, currentBookId, setCurrentBookId } = useLibrary();
  const current = books.find(b=>b.id===currentBookId) ?? null;
  const loc = useLocation();
  if(!current){ return <Navigate to='/' replace state={{ from: loc.pathname }} />; }
  return (
    <div className='layout'>
      <aside className='sidebar'>
        <h1>Lorekeeper</h1>
        <button onClick={()=>setCurrentBookId(null)}>Back to Library</button>
        <p>Currently Editing: {current.title}</p>
        <nav>
          <NavLink to='/dashboard'>Dashboard</NavLink>
          <NavLink to='/characters'>Characters</NavLink>
          <NavLink to='/plot'>Plot</NavLink>
          <NavLink to='/world'>World</NavLink>
          <NavLink to='/writing'>Writing</NavLink>
          <NavLink to='/maps'>Maps</NavLink>
          <NavLink to='/advanced'>Advanced</NavLink>
        </nav>
      </aside>
      <main className='main'><Outlet /></main>
    </div>
  );
}
