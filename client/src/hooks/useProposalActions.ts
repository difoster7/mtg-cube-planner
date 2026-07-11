import { useQueryClient } from '@tanstack/react-query';
import type { AgentProposal, CubeCard } from '@cube/shared';
import { addCardTag, importCards, removeCubeCard, resolveCards, updateCubeNotes } from '../api';

export function useProposalActions(cubeId: number, cards: CubeCard[] | undefined) {
  const queryClient = useQueryClient();

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['cube-cards', cubeId] });
    queryClient.invalidateQueries({ queryKey: ['tags', cubeId] });
    queryClient.invalidateQueries({ queryKey: ['changelog', cubeId] });
  };

  const rowByName = (name: string) =>
    (cards ?? []).find((r) => r.card.name.toLowerCase() === name.toLowerCase());

  return async (proposal: AgentProposal): Promise<void> => {
    if (proposal.kind === 'notes') {
      await updateCubeNotes(cubeId, proposal.notes);
      queryClient.invalidateQueries({ queryKey: ['cube', cubeId] });
      return;
    }
    if (proposal.kind === 'add' || proposal.kind === 'package') {
      const names = proposal.cards.map((c) => c.name);
      const { resolved } = await resolveCards(names);
      const entries = names
        .filter((n) => resolved[n])
        .map((n) => ({
          scryfallId: resolved[n].scryfallId,
          count: 1,
          maybeboard: proposal.kind === 'package',
          tags: [] as string[]
        }));
      if (entries.length) {
        await importCards(cubeId, {
          entries,
          tags:
            proposal.kind === 'package' && proposal.theme.trim()
              ? [proposal.theme.trim()]
              : []
        });
      }
    } else if (proposal.kind === 'cut') {
      for (const cardRef of proposal.cards) {
        const row = rowByName(cardRef.name);
        if (row) await removeCubeCard(cubeId, row.id);
      }
    } else {
      for (const name of proposal.cards) {
        const row = rowByName(name);
        if (!row) continue;
        for (const tag of proposal.tags) await addCardTag(cubeId, row.id, tag);
      }
    }
    invalidate();
  };
}
