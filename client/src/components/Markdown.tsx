import type { ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';

const CARD_REF = /\[\[([^[\]]+)\]\]/g;
const CARD_HREF = '#cardref-';

// The [[...]] preprocessor always produces valid encoding, but a hand-written
// link like [x](#cardref-100%) would make decodeURIComponent throw mid-render.
function decodeCardName(encoded: string) {
  try {
    return decodeURIComponent(encoded);
  } catch {
    return encoded;
  }
}

export function Markdown({
  text,
  renderCardRef
}: {
  text: string;
  renderCardRef?: (name: string) => ReactNode;
}) {
  const processed = renderCardRef
    ? text.replace(CARD_REF, (_, name: string) => `[${name}](${CARD_HREF}${encodeURIComponent(name)})`)
    : text;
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
        a: ({ href, ...props }) =>
          renderCardRef && href?.startsWith(CARD_HREF) ? (
            <>{renderCardRef(decodeCardName(href.slice(CARD_HREF.length)))}</>
          ) : (
            <a className="text-accent hover:underline" href={href} {...props} />
          ),
        code: (props) => <code className="rounded bg-raised px-1 py-0.5 text-[0.9em]" {...props} />,
        pre: (props) => <pre className="my-3 overflow-x-auto rounded-lg bg-raised p-3 text-sm" {...props} />,
        blockquote: (props) => (
          <blockquote className="my-2 border-l-2 border-accent/60 pl-3 italic text-ink-muted" {...props} />
        ),
        hr: (props) => <hr className="my-4 border-edge" {...props} />
      }}
    >
      {processed}
    </ReactMarkdown>
  );
}
