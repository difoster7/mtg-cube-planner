export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface ProposalCard {
  name: string;
  reason?: string;
}

export type AgentProposal =
  | { kind: 'add'; cards: ProposalCard[] }
  | { kind: 'cut'; cards: ProposalCard[] }
  | { kind: 'package'; theme: string; cards: ProposalCard[] }
  | { kind: 'tag'; tags: string[]; cards: string[] }
  | { kind: 'notes'; notes: string; summary?: string };
