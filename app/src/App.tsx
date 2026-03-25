import { Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { LibraryPage } from './pages/LibraryPage';
import { DashboardPage } from './pages/DashboardPage';
import { CharactersPage } from './pages/CharactersPage';
import { PlotPage } from './pages/PlotPage';
import { WorldPage } from './pages/WorldPage';
import { WritingPage } from './pages/WritingPage';
import { MapsPage } from './pages/MapsPage';
import { AdvancedPage } from './pages/AdvancedPage';

export function App() {
  return (
    <Routes>
      <Route path='/' element={<LibraryPage />} />
      <Route element={<AppShell />}>
        <Route path='/dashboard' element={<DashboardPage />} />
        <Route path='/characters' element={<CharactersPage />} />
        <Route path='/plot' element={<PlotPage />} />
        <Route path='/world' element={<WorldPage />} />
        <Route path='/writing' element={<WritingPage />} />
        <Route path='/maps' element={<MapsPage />} />
        <Route path='/advanced' element={<AdvancedPage />} />
      </Route>
      <Route path='*' element={<Navigate to='/' replace />} />
    </Routes>
  );
}
