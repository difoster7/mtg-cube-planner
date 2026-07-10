import ReactMarkdown from 'react-markdown';

export function Markdown({ text }: { text: string }) {
  return (
    <ReactMarkdown
      components={{
        h1: (props) => <h1 className="mb-3 mt-6 text-2xl font-bold tracking-tight first:mt-0" {...props} />,
        h2: (props) => <h2 className="mb-2 mt-5 text-xl font-bold first:mt-0" {...props} />,
        h3: (props) => <h3 className="mb-2 mt-4 text-lg font-semibold first:mt-0" {...props} />,
        h4: (props) => <h4 className="mb-1 mt-3 font-semibold first:mt-0" {...props} />,
        p: (props) => <p className="my-2 leading-relaxed" {...props} />,
        ul: (props) => <ul className="my-2 list-disc space-y-1 pl-6" {...props} />,
        ol: (props) => <ol className="my-2 list-decimal space-y-1 pl-6" {...props} />,
        a: (props) => <a className="text-accent hover:underline" {...props} />,
        code: (props) => <code className="rounded bg-raised px-1 py-0.5 text-[0.9em]" {...props} />,
        pre: (props) => <pre className="my-3 overflow-x-auto rounded-lg bg-raised p-3 text-sm" {...props} />,
        blockquote: (props) => (
          <blockquote className="my-2 border-l-2 border-accent/60 pl-3 italic text-ink-muted" {...props} />
        ),
        hr: (props) => <hr className="my-4 border-edge" {...props} />
      }}
    >
      {text}
    </ReactMarkdown>
  );
}
