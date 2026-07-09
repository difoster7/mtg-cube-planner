import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import type { AgentProposal } from '@cube/shared';
import { agentChat, getAgentSettings, setAgentToken } from '../api';
import { agentBus } from '../agentBus';

type ChatItem =
  | { type: 'user'; content: string }
  | { type: 'assistant'; content: string }
  | { type: 'proposal'; proposal: AgentProposal; status: 'pending' | 'accepted' | 'rejected' };

interface LiveTurn {
  thinking: string;
  text: string;
  tools: string[];
}

const TOOL_LABELS: Record<string, string> = {
  get_cube: 'Reading cube…',
  lookup_card: 'Looking up card…',
  search_scryfall: 'Searching Scryfall…',
  propose_add: 'Proposing additions…',
  propose_cut: 'Proposing cuts…',
  propose_package: 'Proposing a package…',
  propose_tags: 'Proposing tags…'
};
const toolLabel = (name: string) => TOOL_LABELS[name.replace('mcp__cube__', '')] ?? name;

function proposalLabel(p: AgentProposal): string {
  switch (p.kind) {
    case 'add':
      return `Add · ${p.cards.length} card${p.cards.length === 1 ? '' : 's'}`;
    case 'cut':
      return `Cut · ${p.cards.length} card${p.cards.length === 1 ? '' : 's'}`;
    case 'package':
      return `Package "${p.theme}" · ${p.cards.length} card${p.cards.length === 1 ? '' : 's'}`;
    case 'tag':
      return `Tag [${p.tags.join(', ')}] · ${p.cards.length} card${p.cards.length === 1 ? '' : 's'}`;
  }
}

function proposalCardNames(p: AgentProposal): { name: string; reason?: string }[] {
  return p.kind === 'tag' ? p.cards.map((name) => ({ name })) : p.cards;
}

function CardRefText({
  text,
  cardNames,
  imageByName
}: {
  text: string;
  cardNames: string[];
  imageByName: Map<string, string>;
}) {
  if (!cardNames.length) return <>{text}</>;
  const escaped = [...cardNames]
    .sort((a, b) => b.length - a.length)
    .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const parts = text.split(new RegExp(`(${escaped.join('|')})`, 'gi'));
  const lookup = new Set(cardNames.map((n) => n.toLowerCase()));
  return (
    <>
      {parts.map((part, i) => {
        const image = imageByName.get(part.toLowerCase());
        if (!lookup.has(part.toLowerCase())) return <span key={i}>{part}</span>;
        return (
          <span key={i} className="group relative font-semibold text-blue-800">
            {part}
            {image && (
              <span className="pointer-events-none absolute bottom-full left-0 z-30 hidden w-64 group-hover:block">
                <img src={image} alt={part} className="w-64 rounded-lg shadow-xl" />
              </span>
            )}
          </span>
        );
      })}
    </>
  );
}

export function ChatSidebar({
  cubeId,
  cardNames = [],
  imageByName = new Map(),
  onAccept
}: {
  cubeId: number;
  cardNames?: string[];
  imageByName?: Map<string, string>;
  onAccept?: (proposal: AgentProposal) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [items, setItems] = useState<ChatItem[]>([]);
  const [live, setLive] = useState<LiveTurn | null>(null);
  const [keyInput, setKeyInput] = useState('');
  const [sessionId, setSessionId] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const bottomRef = useRef<HTMLDivElement>(null);

  const { data: agentSettings } = useQuery({
    queryKey: ['agent-settings'],
    queryFn: getAgentSettings
  });

  useEffect(
    () =>
      agentBus.subscribe((prompt) => {
        setOpen(true);
        setInput(prompt);
      }),
    []
  );

  useEffect(() => {
    bottomRef.current?.scrollIntoView?.({ behavior: 'smooth' });
  }, [items, live]);

  const saveToken = useMutation({
    mutationFn: (token: string) => setAgentToken(token),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['agent-settings'] })
  });

  const send = useMutation({
    mutationFn: (message: string) =>
      agentChat(cubeId, message, sessionId, {
        onThinking: (t) => setLive((l) => l && { ...l, thinking: l.thinking + t }),
        onText: (t) => setLive((l) => l && { ...l, text: l.text + t }),
        onTool: (name) => setLive((l) => l && { ...l, tools: [...l.tools, name] })
      }),
    onSuccess: (result) => {
      setSessionId(result.sessionId);
      setItems((list) => [
        ...list,
        { type: 'assistant', content: result.reply },
        ...result.proposals.map(
          (proposal) => ({ type: 'proposal', proposal, status: 'pending' }) as const
        )
      ]);
    },
    onSettled: () => setLive(null)
  });

  const submit = () => {
    const content = input.trim();
    if (!content || send.isPending) return;
    setItems((list) => [...list, { type: 'user', content }]);
    setLive({ thinking: '', text: '', tools: [] });
    setInput('');
    send.mutate(content);
  };

  const resolve = async (index: number, accept: boolean) => {
    const item = items[index];
    if (!item || item.type !== 'proposal' || item.status !== 'pending') return;
    if (accept && onAccept) await onAccept(item.proposal);
    setItems((list) =>
      list.map((it, i) =>
        i === index && it.type === 'proposal'
          ? { ...it, status: accept ? 'accepted' : 'rejected' }
          : it
      )
    );
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed bottom-4 right-4 z-20 rounded-full bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-lg"
      >
        Agent
      </button>
    );
  }

  return (
    <aside className="fixed right-0 top-0 z-20 flex h-full w-96 flex-col border-l bg-white shadow-xl">
      <div className="flex items-center justify-between border-b p-3">
        <h2 className="text-sm font-bold">Cube agent</h2>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="px-2 text-gray-500 hover:text-black"
        >
          ✕
        </button>
      </div>

      {agentSettings && !agentSettings.hasToken ? (
        <form
          className="space-y-2 p-4 text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            if (keyInput.trim()) saveToken.mutate(keyInput.trim());
          }}
        >
          <p>
            Run <code>claude setup-token</code> in a terminal (requires Claude Code and a Pro/Max
            subscription), then paste the token here. It is stored on the local server and never
            sent to the browser again.
          </p>
          <input
            value={keyInput}
            onChange={(e) => setKeyInput(e.target.value)}
            type="password"
            placeholder="sk-ant-oat…"
            className="w-full rounded border px-2 py-1"
          />
          <button type="submit" className="rounded bg-blue-600 px-3 py-1 text-white">
            Save token
          </button>
          {saveToken.isError && <p className="text-red-600">{saveToken.error.message}</p>}
        </form>
      ) : (
        <>
          <div className="flex-1 space-y-3 overflow-y-auto p-3 text-sm">
            {items.length === 0 && (
              <p className="text-gray-500">
                Ask about your cube — curve, archetypes, what to add or cut. Suggestions arrive as
                proposals you can accept or reject.
              </p>
            )}
            {items.map((item, i) => {
              if (item.type === 'proposal') {
                return (
                  <div
                    key={i}
                    className="mr-6 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2"
                  >
                    <p className="font-semibold">{proposalLabel(item.proposal)}</p>
                    <ul className="mt-1 list-disc pl-5">
                      {proposalCardNames(item.proposal).map((cardRef) => (
                        <li key={cardRef.name}>
                          {cardRef.name}
                          {cardRef.reason && (
                            <span className="text-gray-600"> — {cardRef.reason}</span>
                          )}
                        </li>
                      ))}
                    </ul>
                    {item.status === 'pending' ? (
                      <div className="mt-2 flex gap-2">
                        <button
                          type="button"
                          onClick={() => resolve(i, true)}
                          className="rounded bg-green-600 px-3 py-0.5 text-white"
                        >
                          Accept
                        </button>
                        <button
                          type="button"
                          onClick={() => resolve(i, false)}
                          className="rounded border px-3 py-0.5"
                        >
                          Reject
                        </button>
                      </div>
                    ) : (
                      <p className="mt-1 text-xs font-semibold uppercase text-gray-500">
                        {item.status}
                      </p>
                    )}
                  </div>
                );
              }
              return (
                <div
                  key={i}
                  className={`rounded-lg px-3 py-2 ${
                    item.type === 'user' ? 'ml-6 bg-blue-50' : 'mr-6 bg-gray-100'
                  }`}
                >
                  {item.type === 'assistant' ? (
                    <CardRefText
                      text={item.content}
                      cardNames={cardNames}
                      imageByName={imageByName}
                    />
                  ) : (
                    item.content
                  )}
                </div>
              );
            })}
            {send.isPending && live && (
              <div className="mr-6 space-y-1 rounded-lg bg-gray-100 px-3 py-2">
                {live.tools.map((name, i) => (
                  <p key={i} className="text-xs text-gray-500">
                    ⚙ {toolLabel(name)}
                  </p>
                ))}
                {live.thinking && (
                  <p className="whitespace-pre-wrap text-xs italic text-gray-400">
                    {live.thinking}
                  </p>
                )}
                {live.text ? (
                  <p className="whitespace-pre-wrap">{live.text}</p>
                ) : (
                  !live.tools.length && !live.thinking && (
                    <p className="text-gray-400">Thinking…</p>
                  )
                )}
              </div>
            )}
            {send.isError && <p className="text-red-600">{send.error.message}</p>}
            <div ref={bottomRef} />
          </div>
          <div className="border-t p-3">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') submit();
              }}
              placeholder="Ask the agent…"
              className="w-full rounded border px-2 py-1.5 text-sm"
            />
          </div>
        </>
      )}
    </aside>
  );
}
