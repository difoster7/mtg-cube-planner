type Handler = (prompt: string) => void;

let handler: Handler | null = null;

export const agentBus = {
  subscribe(h: Handler): () => void {
    handler = h;
    return () => {
      if (handler === h) handler = null;
    };
  },
  discuss(prompt: string) {
    handler?.(prompt);
  }
};
