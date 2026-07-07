import { Route, Routes, useMatch } from 'react-router-dom';
import { ChatSidebar } from './components/ChatSidebar';
import { AnalysisPage } from './pages/AnalysisPage';
import { CubeListPage } from './pages/CubeListPage';
import { CubePage } from './pages/CubePage';
import { DeckPage } from './pages/DeckPage';
import { DraftPage } from './pages/DraftPage';
import { DraftSetupPage } from './pages/DraftSetupPage';
import { HistoryPage } from './pages/HistoryPage';
import { ImportPage } from './pages/ImportPage';

export default function App() {
  const cubeMatch = useMatch('/cubes/:id/*');
  const cubeExact = useMatch('/cubes/:id');
  const cubeId = Number(cubeMatch?.params.id ?? cubeExact?.params.id ?? NaN);
  return (
    <div className="mx-auto max-w-5xl p-6">
      <Routes>
        <Route path="/" element={<CubeListPage />} />
        <Route path="/cubes/:id" element={<CubePage />} />
        <Route path="/cubes/:id/import" element={<ImportPage />} />
        <Route path="/cubes/:id/history" element={<HistoryPage />} />
        <Route path="/cubes/:id/analysis" element={<AnalysisPage />} />
        <Route path="/cubes/:id/draft" element={<DraftSetupPage />} />
        <Route path="/drafts/:id" element={<DraftPage />} />
        <Route path="/decks/:id" element={<DeckPage />} />
      </Routes>
      {!Number.isNaN(cubeId) && <ChatSidebar key={cubeId} cubeId={cubeId} />}
    </div>
  );
}
