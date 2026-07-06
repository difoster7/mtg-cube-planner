import { Route, Routes } from 'react-router-dom';
import { CubeListPage } from './pages/CubeListPage';
import { CubePage } from './pages/CubePage';
import { ImportPage } from './pages/ImportPage';

export default function App() {
  return (
    <div className="mx-auto max-w-5xl p-6">
      <Routes>
        <Route path="/" element={<CubeListPage />} />
        <Route path="/cubes/:id" element={<CubePage />} />
        <Route path="/cubes/:id/import" element={<ImportPage />} />
      </Routes>
    </div>
  );
}
