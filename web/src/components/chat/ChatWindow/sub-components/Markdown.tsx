import { memo, useMemo, type ComponentProps, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { splitMarkdownBlocks } from "../markdownStreamBlocks";

// The safe Markdown renderer for model output (PBI-011, ADR 0031): react-markdown + remark-gfm.
// Safety comes from configuration: `skipHtml` drops raw HTML, the default URL transform empties
// `javascript:` and other unsafe addresses, links stay plain text (as in the stand-in before it),
// and images never render an <img>, so nothing is fetched. Never add rehype-raw.

type Cite = (number: number) => ReactNode;

/** The smallest slice of the Markdown syntax tree (mdast) the citation plugin walks. */
type TreeNode = {
  type: string;
  value?: string;
  children?: TreeNode[];
  data?: { hName?: string; hProperties?: Record<string, unknown> };
};

const MARKER = /\[(\d+)\]/g;

/** Splits one text value into text and citation-marker nodes; null when it has no marker. */
function splitMarkers(value: string): TreeNode[] | null {
  const parts: TreeNode[] = [];
  let last = 0;
  for (const match of value.matchAll(MARKER)) {
    const index = match.index ?? 0;
    if (index > last) parts.push({ type: "text", value: value.slice(last, index) });
    // A marker becomes a <span data-cite="n"> that the `span` override below turns into cite(n).
    parts.push({
      type: "citationMarker",
      children: [{ type: "text", value: match[0] }],
      data: { hName: "span", hProperties: { dataCite: match[1] } },
    });
    last = index + match[0].length;
  }
  if (parts.length === 0) return null;
  if (last < value.length) parts.push({ type: "text", value: value.slice(last) });
  return parts;
}

/** Our own remark plugin: turns `[n]` in text into citation markers (code is left alone). */
function remarkCitations() {
  const walk = (node: TreeNode) => {
    if (!node.children) return;
    node.children = node.children.flatMap((child) => {
      if (child.type === "text" && child.value) return splitMarkers(child.value) ?? [child];
      walk(child);
      return [child];
    });
  };
  return (tree: TreeNode) => walk(tree);
}

/** A wide table scrolls inside its own box, never the page. Kept apart so #94 can lift it. */
function MarkdownTable({ children }: { children?: ReactNode }) {
  return (
    <div
      role="region"
      aria-label="Table in the answer"
      tabIndex={0}
      className="max-w-full overflow-x-auto rounded-xl border border-neutral-200 focus-visible:outline-2 focus-visible:outline-ink"
    >
      <table className="w-max min-w-full border-collapse text-sm leading-6">{children}</table>
    </div>
  );
}

const heading = ({ children }: { children?: ReactNode }) => (
  <h3 className="text-base font-semibold">{children}</h3>
);

/** Shows an address as text after its label, unless it is empty or the same as the label. */
function withAddress(label: ReactNode, address: string | undefined) {
  if (!address || address === label) return label;
  return (
    <>
      {label} ({address})
    </>
  );
}

function components(cite: Cite): Components {
  return {
    h1: heading,
    h2: heading,
    h3: heading,
    h4: heading,
    h5: heading,
    h6: heading,
    ul: ({ children }) => <ul className="flex list-disc flex-col gap-1 pl-5">{children}</ul>,
    ol: ({ children, start }) => (
      <ol start={start} className="flex list-decimal flex-col gap-1 pl-5">
        {children}
      </ol>
    ),
    li: ({ children }) => <li className="[&>ol]:mt-1 [&>ul]:mt-1">{children}</li>,
    code: ({ children, className }) => (
      <code
        className={`rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.9em] ${className ?? ""}`}
      >
        {children}
      </code>
    ),
    pre: ({ children }) => (
      <pre className="max-w-full overflow-x-auto rounded-xl bg-neutral-100 p-3 text-sm leading-6 [overflow-wrap:normal] [&>code]:bg-transparent [&>code]:p-0">
        {children}
      </pre>
    ),
    blockquote: ({ children }) => (
      <blockquote className="flex flex-col gap-3 border-l-2 border-neutral-300 pl-3 text-ink-muted">
        {children}
      </blockquote>
    ),
    hr: () => <hr className="border-neutral-200" />,
    table: MarkdownTable,
    tr: ({ children }) => <tr className="border-b border-neutral-200 last:border-0">{children}</tr>,
    th: ({ children, style }) => (
      <th
        scope="col"
        style={style}
        className="border-b border-neutral-300 px-3 py-2 text-left font-semibold whitespace-nowrap"
      >
        {children}
      </th>
    ),
    td: ({ children, style }) => (
      <td style={style} className="px-3 py-2 align-top whitespace-nowrap">
        {children}
      </td>
    ),
    // Links stay plain text, as in the stand-in: the label, then the address.
    a: ({ children, href }) => <span>{withAddress(children, href)}</span>,
    // Never an <img>: a remote image would be fetched. Show the alt text and the address.
    img: ({ alt, src }) => (
      <span>{withAddress(alt || "Image", typeof src === "string" ? src : undefined)}</span>
    ),
    span: ({ children, ...props }: ComponentProps<"span"> & { "data-cite"?: string }) => {
      const number = props["data-cite"];
      if (number === undefined) return <span>{children}</span>;
      return <span>{cite(Number(number)) ?? children}</span>;
    },
  };
}

const NO_CITE: Cite = () => null;

/**
 * One block of the answer. A finished block does not change, so it is not rendered again while
 * the next one arrives and its elements stay in the page.
 */
const MarkdownBlock = memo(function MarkdownBlock({
  source,
  cite,
}: {
  source: string;
  cite: Cite;
}) {
  const map = useMemo(() => components(cite), [cite]);
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm, remarkCitations]} skipHtml components={map}>
      {source}
    </ReactMarkdown>
  );
});

/**
 * `streaming` is for an answer that is still arriving: each new block fades in (the
 * `.chat-markdown[data-streaming]` rule in globals.css, taken from T3 Code), and one that is
 * finished stays as it is. The effect follows ADR 0031.
 */
export function Markdown({
  source,
  cite = NO_CITE,
  streaming = false,
}: {
  source: string;
  cite?: Cite;
  streaming?: boolean;
}) {
  // Cut only while streaming; whole, the text is parsed once, as before.
  const blocks = streaming ? (splitMarkdownBlocks(source) ?? [source]) : [source];
  return (
    <div
      className="chat-markdown flex min-w-0 flex-col gap-3 text-[0.9375rem] leading-7 [overflow-wrap:anywhere]"
      data-streaming={streaming ? "" : undefined}
    >
      {blocks.map((block, index) => (
        // The blocks only change at the end, so the index is a stable key.
        <MarkdownBlock key={index} source={block} cite={cite} />
      ))}
    </div>
  );
}
