import type { Components } from 'react-markdown'
import { Children, type CSSProperties, type ReactNode } from 'react'
import hljs from 'highlight.js/lib/common'
import { renderWikiAwareLink } from '../markdown/wiki-link-renderer'

function getCodeText(children: ReactNode): string {
  return Children.toArray(children)
    .map((child) => (typeof child === 'string' || typeof child === 'number' ? String(child) : ''))
    .join('')
}

function highlightCode(rawCode: string, language?: string): string {
  const code = rawCode.replace(/\n$/, '')
  if (!code) return ''

  if (language && hljs.getLanguage(language)) {
    return hljs.highlight(code, { language, ignoreIllegals: true }).value
  }

  return hljs.highlightAuto(code).value
}

function classNames(...values: Array<string | undefined>): string {
  return values.filter(Boolean).join(' ')
}

export interface ChatMarkdownComponentOptions {
  onOpenWikiLink?: (slug: string, title: string) => Promise<void> | void
}

export function createChatMarkdownComponents(options: ChatMarkdownComponentOptions = {}): Components {
  const { onOpenWikiLink } = options

  return {
    p: ({ children }) => <p className="text-(--on-surface) leading-7 mb-3 last:mb-0">{children}</p>,
    strong: ({ children }) => <strong className="font-semibold text-(--on-surface)">{children}</strong>,
    em: ({ children }) => <em className="italic">{children}</em>,
    a: ({ href, children }) => renderWikiAwareLink({
      href,
      children,
      onOpenWikiLink,
      linkClassName: 'text-(--kb-accent) hover:underline',
      emptyClassName: 'text-(--on-surface-variant)',
    }),
    ul: ({ children }) => <ul className="list-disc list-outside pl-5 mb-3 space-y-1 text-(--on-surface)">{children}</ul>,
    ol: ({ children }) => <ol className="list-decimal list-outside pl-5 mb-3 space-y-1 text-(--on-surface)">{children}</ol>,
    li: ({ children }) => (
      <li className="pl-1 leading-7 marker:text-(--on-surface-variant) [&>p]:mb-2 [&>p:first-child]:mt-0 [&>p:last-child]:mb-0">
        {children}
      </li>
    ),
    blockquote: ({ children }) => (
      <blockquote className="border-l-4 border-(--kb-accent) pl-3 my-3 text-(--on-surface-variant) italic">
        {children}
      </blockquote>
    ),
    code: ({ className, children, style }) => {
      const rawCode = getCodeText(children)
      const language = className?.match(/language-([\w-]+)/)?.[1]
      const isBlock = Boolean(language) || rawCode.includes('\n')
      if (isBlock) {
        const highlighted = highlightCode(rawCode, language)
        return <code className="hljs block text-sm font-mono" dangerouslySetInnerHTML={{ __html: highlighted }} />
      }

      return (
        <code
          className={classNames('px-1.5 py-0.5 rounded bg-(--kb-card) text-(--kb-accent) text-sm font-mono', className)}
          style={style as CSSProperties | undefined}
        >
          {children}
        </code>
      )
    },
    pre: ({ children }) => (
      <pre className="chat-code-block doiy-scrollbar bg-(--kb-card) border border-(--kb-border) rounded-lg p-3 mb-3 overflow-x-auto">
        {children}
      </pre>
    ),
    table: ({ children }) => (
      <div className="doiy-scrollbar overflow-x-auto mb-3">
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
}
