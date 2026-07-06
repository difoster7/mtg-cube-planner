import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { addCardByName, getCube, listCubeCards, removeCubeCard } from '../api';
import { CardTable } from '../components/CardTable';
import { QuickAdd } from '../components/QuickAdd';

export function CubePage() {
  const cubeId = Number(useParams().id);
  const queryClient = useQueryClient();
  const cardsKey = ['cube-cards', cubeId];

  const { data: cube } = useQuery({ queryKey: ['cube', cubeId], queryFn: () => getCube(cubeId) });
  const { data: cards } = useQuery({ queryKey: cardsKey, queryFn: () => listCubeCards(cubeId) });

  const add = useMutation({
    mutationFn: (name: string) => addCardByName(cubeId, name),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: cardsKey })
  });
  const remove = useMutation({
    mutationFn: (rowId: number) => removeCubeCard(cubeId, rowId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: cardsKey })
  });

  return (
    <div>
      <div className="mb-4 flex items-baseline justify-between">
        <h1 className="text-2xl font-bold">{cube?.name ?? '...'}</h1>
        <div className="flex items-baseline gap-4">
          <span className="text-sm text-gray-600">{cards?.length ?? 0} cards</span>
          <Link to="/" className="text-sm text-blue-700 underline">
            All cubes
          </Link>
        </div>
      </div>
      <div className="mb-4">
        <QuickAdd onAdd={(name) => add.mutateAsync(name)} />
        {add.isError && <p className="mt-1 text-sm text-red-600">{add.error.message}</p>}
      </div>
      <CardTable rows={cards ?? []} onRemove={(id) => remove.mutate(id)} />
    </div>
  );
}
