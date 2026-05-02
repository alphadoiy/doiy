import { Children, isValidElement, type ReactNode } from 'react'
import { parseWikiSlugFromHref } from './wiki-links'

export interface WikiLinkRenderOptions {
  href?: string | null
  children: ReactNode
  onOpenWikiLink?: (slug: string, title: string) => Promise<void> | void
  linkClassName?: string
  emptyClassName?: string
}

function getNodeText(children: ReactNode): string {
  return Children.toArray(children)
    .map((child) => {
      if (typeof child === 'string' || typeof child === 'number') return String(child)
      if (isValidElement<{ children?: ReactNode }>(child)) return getNodeText(child.props.children)
      return ''
    })
    .join('')
}

export function renderWikiAwareLink({
  href,
  children,
  onOpenWikiLink,
  linkClassName,
  emptyClassName,
}: WikiLinkRenderOptions) {
  if (!href) {
    return <span className={emptyClassName}>{children}</span>
  }

  const wikiSlug = parseWikiSlugFromHref(href)
  if (wikiSlug && onOpenWikiLink) {
    const title = getNodeText(children).trim() || wikiSlug
    return (
      <a
        href={href}
        className={linkClassName}
        onClick={(event) => {
          event.preventDefault()
          void onOpenWikiLink(wikiSlug, title)
        }}
      >
        {children}
      </a>
    )
  }

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={linkClassName}
    >
      {children}
    </a>
  )
}
