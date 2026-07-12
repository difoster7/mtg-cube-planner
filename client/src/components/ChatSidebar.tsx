import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import type { AgentProposal } from '@cube/shared';
import { agentChat, getAgentSettings, getCardPreview, setAgentToken } from '../api';
import { agentBus } from '../agentBus';
import { Markdown } from './Markdown';

type ChatItem =
  | { type: 'user'; content: string }
  | { type: 'assistant'; content: string }
  | {
      type: 'proposal';
      proposal: AgentProposal;
      status: 'pending' | 'accepted' | 'rejected';
      tag?: string;
    };

interface LiveTurn {
  thinking: string;
  text: string;
  tools: string[];
}

const TOOL_LABELS: Record<string, string> = {
  get_cube: 'Reading cube…',
  get_notes: 'Reading notes…',
  lookup_card: 'Looking up card…',
  search_scryfall: 'Searching Scryfall…',
  propose_add: 'Proposing additions…',
  propose_cut: 'Proposing cuts…',
  propose_notes: 'Proposing notes edit…',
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
    case 'notes':
      return 'Edit cube notes';
  }
}

function proposalCardNames(p: AgentProposal): { name: string; reason?: string }[] {
  if (p.kind === 'notes') return [];
  return p.kind === 'tag' ? p.cards.map((name) => ({ name })) : p.cards;
}

function CardRef({ name, imageByName }: { name: string; imageByName: Map<string, string> }) {
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const known = imageByName.get(name.toLowerCase());
  const { data } = useQuery({
    queryKey: ['card-preview', name.toLowerCase()],
    queryFn: () => getCardPreview(name),
    enabled: !!anchor && !known,
    staleTime: Infinity,
    retry: false
  });
  const image = known ?? data?.imageNormal;
  // w-64 preview at the 63/88 card aspect is ~358px tall; keep it inside the viewport
  const top = anchor ? Math.max(8, Math.min(anchor.top, window.innerHeight - 366)) : 0;
  return (
    <span
      onMouseEnter={(e) => setAnchor(e.currentTarget.getBoundingClientRect())}
      onMouseLeave={() => setAnchor(null)}
      className="font-semibold text-accent"
    >
      {name}
      {anchor && image && (
        <span
          className="pointer-events-none fixed z-50 w-64"
          style={{ top, right: window.innerWidth - anchor.left + 8 }}
        >
          <img src={image} alt={name} className="w-64 rounded-lg shadow-xl" />
        </span>
      )}
    </span>
  );
}

export function ChatSidebar({
  cubeId,
  imageByName = new Map(),
  onAccept
}: {
  cubeId: number;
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
  const inputRef = useRef<HTMLTextAreaElement>(null);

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
    if (open) bottomRef.current?.scrollIntoView?.({ behavior: 'smooth' });
  }, [items, live, open]);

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
          (proposal) =>
            ({
              type: 'proposal',
              proposal,
              status: 'pending',
              tag: proposal.kind === 'package' ? proposal.theme : undefined
            }) as const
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
    if (inputRef.current) inputRef.current.style.height = 'auto';
    send.mutate(content);
  };

  const removeCard = (index: number, name: string) =>
    setItems((list) =>
      list.map((it, i) => {
        if (i !== index || it.type !== 'proposal' || it.proposal.kind === 'notes') return it;
        const p = it.proposal;
        const proposal =
          p.kind === 'tag'
            ? { ...p, cards: p.cards.filter((n) => n !== name) }
            : { ...p, cards: p.cards.filter((c) => c.name !== name) };
        return { ...it, proposal };
      })
    );

  const resolve = async (index: number, accept: boolean) => {
    const item = items[index];
    if (!item || item.type !== 'proposal' || item.status !== 'pending') return;
    const proposal =
      item.proposal.kind === 'package'
        ? { ...item.proposal, theme: item.tag ?? item.proposal.theme }
        : item.proposal;
    if (accept && onAccept) await onAccept(proposal);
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
        className="fixed bottom-4 right-4 z-20 rounded-full bg-accent px-4 py-2 text-sm font-semibold text-slate-950 shadow-lg shadow-black/50 transition-colors duration-150 hover:bg-amber-300"
      >
        Agent
      </button>
    );
  }

  return (
    <aside className="fixed right-0 top-0 z-40 flex h-full w-96 flex-col border-l border-edge bg-surface shadow-xl shadow-black/50">
      <div className="flex items-center justify-between border-b border-edge p-3">
        <h2 className="text-sm font-bold">Cube agent</h2>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="px-2 text-ink-muted transition-colors duration-150 hover:text-ink"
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
            className="w-full rounded-lg border border-edge bg-base px-2 py-1 text-ink placeholder:text-ink-muted/60 focus:border-accent focus:outline-none"
          />
          <button type="submit" className="rounded-lg bg-accent px-3 py-1 font-semibold text-slate-950 transition-colors duration-150 hover:bg-amber-300">
            Save token
          </button>
          {saveToken.isError && <p className="text-red-400">{saveToken.error.message}</p>}
        </form>
      ) : (
        <>
          <div className="flex-1 space-y-3 overflow-y-auto p-3 text-sm">
            {items.length === 0 && (
              <p className="text-ink-muted">
                Ask about your cube — curve, archetypes, what to add or cut. Suggestions arrive as
                proposals you can accept or reject.
              </p>
            )}
            {items.map((item, i) => {
              if (item.type === 'proposal') {
                return (
                  <div
                    key={i}
                    className="mr-6 rounded-lg border border-accent/40 bg-accent/10 px-3 py-2"
                  >
                    <p className="font-semibold">{proposalLabel(item.proposal)}</p>
                    {item.proposal.kind === 'notes' ? (
                      <>
                        {item.proposal.summary && (
                          <p className="mt-1 text-ink-muted">{item.proposal.summary}</p>
                        )}
                        <pre className="mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap rounded-lg bg-base/60 p-2 text-xs">
                          {item.proposal.notes}
                        </pre>
                      </>
                    ) : (
                      <ul className="mt-1 list-disc pl-5">
                        {proposalCardNames(item.proposal).map((cardRef) => (
                          <li key={cardRef.name}>
                            <CardRef name={cardRef.name} imageByName={imageByName} />
                            {cardRef.reason && (
                              <span className="text-ink-muted"> — {cardRef.reason}</span>
                            )}
                            {item.status === 'pending' && (
                              <button
                                type="button"
                                aria-label={`Remove ${cardRef.name}`}
                                onClick={() => removeCard(i, cardRef.name)}
                                className="ml-1.5 px-1 text-xs text-ink-muted transition-colors duration-150 hover:text-red-400"
                              >
                                ✕
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                    {item.proposal.kind === 'package' && item.status === 'pending' && (
                      <label className="mt-2 block text-xs text-ink-muted">
                        Tag to apply (leave empty for none)
                        <input
                          value={item.tag ?? ''}
                          onChange={(e) =>
                            setItems((list) =>
                              list.map((it, j) =>
                                j === i && it.type === 'proposal'
                                  ? { ...it, tag: e.target.value }
                                  : it
                              )
                            )
                          }
                          className="mt-1 w-full rounded-lg border border-edge bg-base px-2 py-1 text-sm text-ink focus:border-accent focus:outline-none"
                        />
                      </label>
                    )}
                    {item.status === 'pending' ? (
                      <div className="mt-2 flex gap-2">
                        <button
                          type="button"
                          onClick={() => resolve(i, true)}
                          disabled={
                            item.proposal.kind !== 'notes' &&
                            proposalCardNames(item.proposal).length === 0
                          }
                          className="rounded-lg bg-emerald-500 px-3 py-0.5 font-medium text-emerald-950 transition-colors duration-150 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          Accept
                        </button>
                        <button
                          type="button"
                          onClick={() => resolve(i, false)}
                          className="rounded-lg border border-edge px-3 py-0.5 text-ink-muted transition-colors duration-150 hover:text-ink"
                        >
                          Reject
                        </button>
                      </div>
                    ) : (
                      <p className="mt-1 text-xs font-semibold uppercase text-ink-muted">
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
                    item.type === 'user'
                      ? 'ml-6 whitespace-pre-wrap bg-raised'
                      : 'mr-6 border border-edge bg-base/60'
                  }`}
                >
                  {item.type === 'assistant' ? (
                    <Markdown
                      text={item.content}
                      renderCardRef={(name) => <CardRef name={name} imageByName={imageByName} />}
                    />
                  ) : (
                    item.content
                  )}
                </div>
              );
            })}
            {send.isPending && live && (
              <div className="mr-6 space-y-1 rounded-lg border border-edge bg-base/60 px-3 py-2">
                {live.tools.map((name, i) => (
                  <p key={i} className="text-xs text-ink-muted">
                    ⚙ {toolLabel(name)}
                  </p>
                ))}
                {live.thinking && (
                  <p className="whitespace-pre-wrap text-xs italic text-ink-muted/80">
                    {live.thinking}
                  </p>
                )}
                {live.text ? (
                  <Markdown
                    text={live.text}
                    renderCardRef={(name) => <CardRef name={name} imageByName={imageByName} />}
                  />
                ) : (
                  !live.tools.length && !live.thinking && (
                    <p className="text-ink-muted">Thinking…</p>
                  )
                )}
              </div>
            )}
            {send.isError && <p className="text-red-400">{send.error.message}</p>}
            <div ref={bottomRef} />
          </div>
          <div className="border-t border-edge p-3">
            <textarea
              ref={inputRef}
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                e.target.style.height = 'auto';
                e.target.style.height = `${Math.min(e.target.scrollHeight, 128)}px`;
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  submit();
                }
              }}
              rows={1}
              placeholder="Ask the agent…"
              className="max-h-32 w-full resize-none overflow-y-auto rounded-lg border border-edge bg-base px-2 py-1.5 text-sm text-ink placeholder:text-ink-muted/60 focus:border-accent focus:outline-none"
            />
          </div>
        </>
      )}
    </aside>
  );
}
