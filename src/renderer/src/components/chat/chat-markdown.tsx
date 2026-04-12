import type { Components } from 'react-markdown'

export const chatMarkdownComponents: Components = {
  p: ({ children }) => <p className="text-(--on-surface) leading-7 mb-3 last:mb-0">{children}</p>,
  strong: ({ children }) => <strong className="font-semibold text-(--on-surface)">{children}</strong>,
  em: ({ children }) => <em className="italic">{children}</em>,
  a: ({ href, children }) => (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="text-(--kb-accent) hover:underline"
    >
      {children}
    </a>
  ),
  ul: ({ children }) => <ul className="list-disc list-inside mb-3 space-y-1 text-(--on-surface)">{children}</ul>,
  ol: ({ children }) => <ol className="list-decimal list-inside mb-3 space-y-1 text-(--on-surface)">{children}</ol>,
  li: ({ children }) => <li className="leading-7">{children}</li>,
  blockquote: ({ children }) => (
    <blockquote className="border-l-4 border-(--kb-accent) pl-3 my-3 text-(--on-surface-variant) italic">
      {children}
    </blockquote>
  ),
  code: ({ className, children }) => {
    const isBlock = className?.includes('language-')
    if (isBlock) {
      return <code className="block text-sm font-mono">{children}</code>
    }

    return (
      <code className="px-1.5 py-0.5 rounded bg-(--kb-card) text-(--kb-accent) text-sm font-mono">
        {children}
      </code>
    )
  },
  pre: ({ children }) => (
    <pre className="bg-(--kb-card) border border-(--kb-border) rounded-lg p-3 mb-3 overflow-x-auto">{children}</pre>
  ),
  table: ({ children }) => (
    <div className="overflow-x-auto mb-3">
      <table className="min-w-full border-collapse border border-(--kb-border)">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead className="bg-(--kb-card)">{children}</thead>,
  tr: ({ children }) => <tr className="border-b border-(--kb-border)">{children}</tr>,
  th: ({ children }) => (
    <th className="px-3 py-2 text-left font-semibold text-(--on-surface) border-r border-(--kb-border) last:border-r-0">
      {children}
    </th>
  ),
  td: ({ children }) => (
    <td className="px-3 py-2 text-(--on-surface) border-r border-(--kb-border) last:border-r-0">{children}</td>
  ),
  hr: () => <hr className="my-4 border-t border-(--kb-border)" />,
}
