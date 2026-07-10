import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { Route, Routes, useMatch } from 'react-router-dom';
import { listCubeCards } from './api';
import { AppShell } from './components/AppShell';
import { ChatSidebar } from './components/ChatSidebar';
import { useProposalActions } from './hooks/useProposalActions';
import { AnalysisPage } from './pages/AnalysisPage';
import { CubeListPage } from './pages/CubeListPage';
import { CubePage } from './pages/CubePage';
import { DeckPage } from './pages/DeckPage';
import { DraftPage } from './pages/DraftPage';
import { DraftSetupPage } from './pages/DraftSetupPage';
import { HistoryPage } from './pages/HistoryPage';
import { ImportPage } from './pages/ImportPage';
import { NotesPage } from './pages/NotesPage';
import { PrintPage } from './pages/PrintPage';

export default function App() {
  const cubeMatch = useMatch('/cubes/:id/*');
  const cubeExact = useMatch('/cubes/:id');
  const cubeId = Number(cubeMatch?.params.id ?? cubeExact?.params.id ?? NaN);
  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<CubeListPage />} />
        <Route path="/cubes/:id" element={<CubePage />} />
        <Route path="/cubes/:id/notes" element={<NotesPage />} />
        <Route path="/cubes/:id/import" element={<ImportPage />} />
        <Route path="/cubes/:id/history" element={<HistoryPage />} />
        <Route path="/cubes/:id/analysis" element={<AnalysisPage />} />
        <Route path="/cubes/:id/print" element={<PrintPage />} />
        <Route path="/cubes/:id/draft" element={<DraftSetupPage />} />
        <Route path="/drafts/:id" element={<DraftPage />} />
        <Route path="/decks/:id" element={<DeckPage />} />
      </Routes>
      {!Number.isNaN(cubeId) && <CubeAgent key={cubeId} cubeId={cubeId} />}
    </AppShell>
  );
}

function CubeAgent({ cubeId }: { cubeId: number }) {
  const { data: cards } = useQuery({
    queryKey: ['cube-cards', cubeId],
    queryFn: () => listCubeCards(cubeId)
  });
  const onAccept = useProposalActions(cubeId, cards);
  const names = useMemo(() => [...new Set((cards ?? []).map((r) => r.card.name))], [cards]);
  const imageByName = useMemo(
    () => new Map((cards ?? []).map((r) => [r.card.name.toLowerCase(), r.card.imageNormal])),
    [cards]
  );
  return (
    <ChatSidebar cubeId={cubeId} cardNames={names} imageByName={imageByName} onAccept={onAccept} />
  );
}
