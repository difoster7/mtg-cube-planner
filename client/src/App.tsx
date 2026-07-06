import { Route, Routes } from 'react-router-dom';
import { CubeListPage } from './pages/CubeListPage';

export default function App() {
  return (
    <div className="mx-auto max-w-5xl p-6">
      <Routes>
        <Route path="/" element={<CubeListPage />} />
        <Route path="/cubes/:id" element={<div>Cube view coming in Task 9</div>} />
      </Routes>
    </div>
  );
}
