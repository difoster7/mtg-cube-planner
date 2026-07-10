import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { createCube, deleteCube, listCubes } from '../api';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';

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
  const remove = useMutation({
    mutationFn: deleteCube,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['cubes'] });
    }
  });

  return (
    <div>
      <h1 className="mb-6 text-2xl font-bold tracking-tight">My Cubes</h1>
      <form
        className="mb-8 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) create.mutate(name.trim());
        }}
      >
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="New cube name..."
          className="w-64"
        />
        <Button type="submit" variant="primary">
          Create
        </Button>
      </form>
      {isLoading && <p className="text-sm text-ink-muted">Loading...</p>}
      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {cubes?.map((cube) => (
          <li key={cube.id} className="relative">
            <Link
              to={`/cubes/${cube.id}`}
              className="block rounded-xl border border-edge bg-surface p-5 transition-colors duration-150 hover:border-accent/60 hover:bg-raised"
            >
              <span className="text-lg font-semibold">{cube.name}</span>
              <span className="mt-1 block text-xs text-ink-muted">
                Created {new Date(cube.createdAt).toLocaleDateString()}
              </span>
            </Link>
            <button
              type="button"
              onClick={() => {
                if (
                  window.confirm(
                    `Delete "${cube.name}"? This permanently removes its cards, tags, drafts, and history.`
                  )
                )
                  remove.mutate(cube.id);
              }}
              className="absolute right-3 top-3 px-2 text-ink-muted transition-colors duration-150 hover:text-red-400"
              title="Delete cube"
            >
              ✕
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
