import { useEffect, useRef } from "react";
import ReactMarkdown from "react-markdown";
import type { CitationFocusTarget } from "../../store";
import { useTabStore } from "../../store/useTabStore";
import { wikiRemarkPlugins } from "../markdown/wiki-links";
import { renderWikiAwareLink } from "../markdown/wiki-link-renderer";

interface MarkdownViewerProps {
  content: string;
  citationFocus?: CitationFocusTarget | null;
  onCitationFocusConsumed?: () => void;
}

export default function MarkdownViewer({ content, citationFocus, onCitationFocusConsumed }: MarkdownViewerProps) {
  const articleRef = useRef<HTMLElement | null>(null);
  const paragraphRefs = useRef(new Map<number, HTMLParagraphElement>());
  const openWikiFilePreviewTab = useTabStore((s) => s.openWikiFilePreviewTab);
  const paragraphCounterRef = useRef(0);
  paragraphCounterRef.current = 0;

  useEffect(() => {
    if (!citationFocus) return;

    const rangeSnippet = (() => {
      if (typeof citationFocus.startOffset !== "number" || typeof citationFocus.endOffset !== "number") return "";
      if (citationFocus.offsetScope !== "document") return "";
      if (citationFocus.endOffset <= citationFocus.startOffset) return "";
      return content.slice(citationFocus.startOffset, citationFocus.endOffset).trim();
    })();

    if (rangeSnippet && articleRef.current) {
      const compactSnippet = rangeSnippet
        .replace(/[`*_#[\]()>!-]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 64);
      if (compactSnippet) {
        const paragraphs = Array.from(articleRef.current.querySelectorAll("p"));
        const target = paragraphs.find((node) =>
          node.textContent?.replace(/\s+/g, " ").includes(compactSnippet),
        );
        if (target) {
          target.scrollIntoView({ behavior: "smooth", block: "center" });
          onCitationFocusConsumed?.();
          return;
        }
      }
    }

    const quote = citationFocus.quote?.trim();
    if (quote && articleRef.current) {
      const compactQuote = quote.slice(0, 48);
      const paragraphs = Array.from(articleRef.current.querySelectorAll("p"));
      const target = paragraphs.find((node) => node.textContent?.includes(compactQuote));
      if (target) {
        target.scrollIntoView({ behavior: "smooth", block: "center" });
        onCitationFocusConsumed?.();
        return;
      }
    }

    if (citationFocus.paragraph) {
      const target = paragraphRefs.current.get(citationFocus.paragraph);
      if (target) {
        target.scrollIntoView({ behavior: "smooth", block: "center" });
        onCitationFocusConsumed?.();
      }
    }
  }, [
    content,
    citationFocus,
    citationFocus?.nonce,
    citationFocus?.paragraph,
    citationFocus?.quote,
    citationFocus?.startOffset,
    citationFocus?.endOffset,
    citationFocus?.offsetScope,
    citationFocus,
    onCitationFocusConsumed,
  ]);

  return (
    <div className="md-viewer-scroll doiy-scrollbar-stable flex-1 overflow-auto">
      <article ref={articleRef} className="max-w-3xl mx-auto px-8 py-8">
        <ReactMarkdown
          remarkPlugins={wikiRemarkPlugins}
          components={{
            // Headings
            h1: ({ children }) => (
              <h1 className="text-2xl font-bold text-(--on-surface) mt-8 mb-4 first:mt-0 border-b border-(--kb-border) pb-2">
                {children}
              </h1>
            ),
            h2: ({ children }) => (
              <h2 className="text-xl font-semibold text-(--on-surface) mt-6 mb-3">
                {children}
              </h2>
            ),
            h3: ({ children }) => (
              <h3 className="text-lg font-medium text-(--on-surface) mt-5 mb-2">
                {children}
              </h3>
            ),
            h4: ({ children }) => (
              <h4 className="text-base font-medium text-(--on-surface) mt-4 mb-2">
                {children}
              </h4>
            ),
            h5: ({ children }) => (
              <h5 className="text-sm font-medium text-(--on-surface) mt-3 mb-1">
                {children}
              </h5>
            ),
            h6: ({ children }) => (
              <h6 className="text-sm font-medium text-(--on-surface-variant) mt-3 mb-1">
                {children}
              </h6>
            ),

            // Paragraphs and text
            p: ({ children }) => {
              const paragraph = ++paragraphCounterRef.current;
              return (
                <p
                  ref={(node) => {
                    if (node) {
                      paragraphRefs.current.set(paragraph, node);
                    } else {
                      paragraphRefs.current.delete(paragraph);
                    }
                  }}
                  data-paragraph={paragraph}
                  className="text-(--on-surface) leading-7 mb-4"
                >
                  {children}
                </p>
              );
            },
            strong: ({ children }) => (
              <strong className="font-semibold text-(--on-surface)">{children}</strong>
            ),
            em: ({ children }) => (
              <em className="italic">{children}</em>
            ),
            del: ({ children }) => (
              <del className="line-through text-(--on-surface-variant)">{children}</del>
            ),

            // Links
            a: ({ href, children }) => renderWikiAwareLink({
              href,
              children,
              onOpenWikiLink: openWikiFilePreviewTab,
              linkClassName: "cursor-pointer text-(--kb-accent) hover:underline",
              emptyClassName: "text-(--on-surface-variant)",
            }),

            // Lists
            ul: ({ children }) => (
              <ul className="list-disc list-outside pl-5 mb-4 space-y-1 text-(--on-surface)">
                {children}
              </ul>
            ),
            ol: ({ children }) => (
              <ol className="list-decimal list-outside pl-5 mb-4 space-y-1 text-(--on-surface)">
                {children}
              </ol>
            ),
            li: ({ children }) => (
              <li className="pl-1 leading-7 marker:text-(--on-surface-variant) [&>p]:mb-2 [&>p:first-child]:mt-0 [&>p:last-child]:mb-0">
                {children}
              </li>
            ),

            // Blockquote
            blockquote: ({ children }) => (
              <blockquote className="border-l-4 border-(--kb-accent) pl-4 my-4 text-(--on-surface-variant) italic">
                {children}
              </blockquote>
            ),

            // Code
            code: ({ className, children }) => {
              const isBlock = className?.includes("language-");
              if (isBlock) {
                return (
                  <code className="block text-sm font-mono">{children}</code>
                );
              }
              return (
                <code className="px-1.5 py-0.5 rounded bg-(--kb-card) text-(--kb-accent) text-sm font-mono">
                  {children}
                </code>
              );
            },
            pre: ({ children }) => (
              <pre className="doiy-scrollbar bg-(--kb-card) border border-(--kb-border) rounded-lg p-4 mb-4 overflow-x-auto">
                {children}
              </pre>
            ),

            // Tables (GFM)
            table: ({ children }) => (
              <div className="doiy-scrollbar overflow-x-auto mb-4">
                <table className="min-w-full border-collapse border border-(--kb-border)">
                  {children}
                </table>
              </div>
            ),
            thead: ({ children }) => (
              <thead className="bg-(--kb-card)">{children}</thead>
            ),
            tbody: ({ children }) => <tbody>{children}</tbody>,
            tr: ({ children }) => (
              <tr className="border-b border-(--kb-border)">{children}</tr>
            ),
            th: ({ children }) => (
              <th className="px-4 py-2 text-left font-semibold text-(--on-surface) border-r border-(--kb-border) last:border-r-0">
                {children}
              </th>
            ),
            td: ({ children }) => (
              <td className="px-4 py-2 text-(--on-surface) border-r border-(--kb-border) last:border-r-0">
                {children}
              </td>
            ),

            // Horizontal rule
            hr: () => <hr className="my-6 border-t border-(--kb-border)" />,

            // Images
            img: ({ src, alt }) => (
              <img
                src={src}
                alt={alt ?? ""}
                className="max-w-full h-auto rounded-lg my-4"
              />
            ),

            // Task lists (GFM)
            input: ({ checked }) => (
              <input
                type="checkbox"
                checked={checked}
                readOnly
                className="mr-2 rounded border-(--kb-border)"
              />
            ),
          }}
        >
          {content}
        </ReactMarkdown>
      </article>
    </div>
  );
}
