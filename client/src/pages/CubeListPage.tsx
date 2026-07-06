import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { createCube, listCubes } from '../api';

export function CubeListPage() {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const { data: cubes, isLoading } = useQuery({ queryKey: ['cubes'], queryFn: listCubes });
  const create = useMutation({
    mutationFn: createCube,
    onSuccess: () => {
      setName('');
      queryClient.invalidateQueries({ queryKey: ['cubes'] });
    }
  });

  return (
    <div>
      <h1 className="mb-4 text-2xl font-bold">My Cubes</h1>
      <form
        className="mb-6 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) create.mutate(name.trim());
        }}
      >
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="New cube name..."
          className="rounded border px-3 py-2"
        />
        <button type="submit" className="rounded bg-blue-600 px-4 py-2 text-white">
          Create
        </button>
      </form>
      {isLoading && <p>Loading...</p>}
      <ul className="space-y-2">
        {cubes?.map((cube) => (
          <li key={cube.id}>
            <Link to={`/cubes/${cube.id}`} className="text-blue-700 underline">
              {cube.name}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
