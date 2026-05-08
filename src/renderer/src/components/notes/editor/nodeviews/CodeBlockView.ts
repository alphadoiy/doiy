import type { Node as ProseMirrorNode } from 'prosemirror-model'
import type { EditorView, NodeView, NodeViewConstructor } from 'prosemirror-view'
import hljs from 'highlight.js'
import { CODE_LANGUAGE_OPTIONS, getCodeLanguageLabel } from '@/shared/editor/code-languages'

const HL_ATTR = 'data-hl-text'

const CHEVRON_SVG = `<svg width="10" height="10" viewBox="0 0 10 10" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M2.5 3.75L5 6.25L7.5 3.75" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/></svg>`
const COPY_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><rect x="9" y="9" width="13" height="13" rx="2" stroke="currentColor" stroke-width="1.75"/><path d="M5 15H4C2.89543 15 2 14.1046 2 13V4C2 2.89543 2.89543 2 4 2H13C14.1046 2 15 2.89543 15 4V5" stroke="currentColor" stroke-width="1.75"/></svg>`
const CHECK_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M5 13L9 17L19 7" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`

export class CodeBlockView implements NodeView {
  dom: HTMLElement
  contentDOM: HTMLElement

  private overlay: HTMLDivElement
  private toolbar: HTMLDivElement
  private langBtn: HTMLButtonElement
  private copyBtn: HTMLButtonElement
  private langMenu: HTMLDivElement | null = null
  private node: ProseMirrorNode
  private view: EditorView
  private getPos: () => number | undefined
  private menuCleanup: (() => void) | null = null
  private copyTimeout: ReturnType<typeof setTimeout> | null = null

  constructor(node: ProseMirrorNode, view: EditorView, getPos: () => number | undefined) {
    this.node = node
    this.view = view
    this.getPos = getPos

    const language = this.getLanguage()

    this.dom = document.createElement('pre')
    this.dom.className = 'notes-code'
    if (language) this.dom.dataset.language = language

    this.toolbar = document.createElement('div')
    this.toolbar.className = 'notes-code-toolbar-overlay'
    this.toolbar.contentEditable = 'false'
    const toolbarInner = document.createElement('div')
    toolbarInner.className = 'notes-code-toolbar'

    this.langBtn = document.createElement('button')
    this.langBtn.className = 'notes-code-lang-btn'
    this.langBtn.type = 'button'
    this.updateLangBtnContent(language)
    this.langBtn.addEventListener('click', this.handleLangBtnClick)

    this.copyBtn = document.createElement('button')
    this.copyBtn.className = 'notes-code-copy-btn'
    this.copyBtn.type = 'button'
    this.copyBtn.innerHTML = COPY_SVG
    this.copyBtn.title = '复制代码'
    this.copyBtn.addEventListener('click', this.handleCopyClick)

    toolbarInner.appendChild(this.langBtn)
    toolbarInner.appendChild(this.copyBtn)
    this.toolbar.appendChild(toolbarInner)

    this.contentDOM = document.createElement('code')
    if (language) this.contentDOM.className = `language-${language}`

    this.overlay = document.createElement('div')
    this.overlay.className = 'notes-code-hl-overlay'
    this.overlay.setAttribute('aria-hidden', 'true')
    this.overlay.contentEditable = 'false'

    this.dom.appendChild(this.toolbar)
    this.dom.appendChild(this.contentDOM)
    this.dom.appendChild(this.overlay)

    this.runHighlight()
  }

  update(node: ProseMirrorNode): boolean {
    if (node.type !== this.node.type) return false
    this.node = node

    const language = this.getLanguage()
    if (language) {
      this.dom.dataset.language = language
      this.contentDOM.className = `language-${language}`
    } else {
      delete this.dom.dataset.language
      this.contentDOM.className = ''
    }
    this.updateLangBtnContent(language)

    this.runHighlight()
    return true
  }

  ignoreMutation(mutation: { type: string; target: Node }): boolean {
    if (this.contentDOM.contains(mutation.target)) return false
    if (mutation.target === this.dom) return false
    return true
  }

  stopEvent(event: Event): boolean {
    if (event.type === 'click' && this.toolbar.contains(event.target as Node)) return true
    if (!(event instanceof KeyboardEvent)) return false
    if (event.key === 'Tab') {
      event.preventDefault()
      this.handleTab(event.shiftKey)
      return true
    }
    return false
  }

  destroy(): void {
    this.closeLangMenu()
    this.langBtn.removeEventListener('click', this.handleLangBtnClick)
    this.copyBtn.removeEventListener('click', this.handleCopyClick)
    if (this.copyTimeout) clearTimeout(this.copyTimeout)
  }

  selectNode(): void {
    this.dom.classList.add('ProseMirror-selectednode')
  }

  deselectNode(): void {
    this.dom.classList.remove('ProseMirror-selectednode')
  }

  private getLanguage(): string | null {
    const lang = this.node.attrs.language
    return typeof lang === 'string' && lang.trim() ? lang.trim() : null
  }

  private updateLangBtnContent(language: string | null): void {
    const label = getCodeLanguageLabel(language)
    this.langBtn.innerHTML = ''
    const span = document.createElement('span')
    span.textContent = label
    this.langBtn.appendChild(span)
    const chevron = document.createElement('span')
    chevron.className = 'notes-code-lang-chevron'
    chevron.innerHTML = CHEVRON_SVG
    this.langBtn.appendChild(chevron)
  }

  private runHighlight(): void {
    const text = this.node.textContent
    if (!text.trim()) {
      this.overlay.innerHTML = ''
      this.overlay.removeAttribute(HL_ATTR)
      return
    }
    if (this.overlay.getAttribute(HL_ATTR) === text) return

    const language = this.getLanguage()
    const result = language
      ? hljs.highlight(text, { language, ignoreIllegals: true })
      : hljs.highlightAuto(text)

    this.overlay.innerHTML = result.value
    this.overlay.setAttribute(HL_ATTR, text)
  }

  private handleTab(shiftKey: boolean): void {
    const { state, dispatch } = this.view
    const { from, to } = state.selection
    if (shiftKey) {
      const lineStart = state.doc.resolve(from).start()
      const textBefore = state.doc.textBetween(lineStart, from, '\0')
      if (textBefore.endsWith('  ')) {
        dispatch(state.tr.delete(from - 2, from))
      }
    } else {
      dispatch(state.tr.insertText('  ', from, to))
    }
  }

  private handleCopyClick = (event: MouseEvent): void => {
    event.preventDefault()
    event.stopPropagation()
    const text = this.node.textContent
    navigator.clipboard.writeText(text).then(() => {
      this.copyBtn.innerHTML = CHECK_SVG
      this.copyBtn.classList.add('copied')
      if (this.copyTimeout) clearTimeout(this.copyTimeout)
      this.copyTimeout = setTimeout(() => {
        this.copyBtn.innerHTML = COPY_SVG
        this.copyBtn.classList.remove('copied')
        this.copyTimeout = null
      }, 1500)
    })
  }

  private handleLangBtnClick = (event: MouseEvent): void => {
    event.preventDefault()
    event.stopPropagation()
    if (this.langMenu) {
      this.closeLangMenu()
      return
    }
    this.openLangMenu()
  }

  private openLangMenu(): void {
    const menu = document.createElement('div')
    menu.className = 'notes-code-language-menu'

    const searchInput = document.createElement('input')
    searchInput.type = 'text'
    searchInput.placeholder = '搜索语言...'
    searchInput.className = 'notes-code-language-search'
    menu.appendChild(searchInput)

    const sep = document.createElement('div')
    sep.className = 'notes-code-language-separator'
    menu.appendChild(sep)

    const list = document.createElement('div')
    list.className = 'notes-code-language-list'
    menu.appendChild(list)

    const currentLang = this.getLanguage()

    const renderItems = (filter: string) => {
      list.innerHTML = ''
      const query = filter.toLowerCase()
      const filtered = CODE_LANGUAGE_OPTIONS.filter(
        (opt) => !query || opt.label.toLowerCase().includes(query) || opt.value.toLowerCase().includes(query),
      )
      for (const option of filtered) {
        const item = document.createElement('button')
        item.type = 'button'
        item.className = 'notes-code-language-item'
        if (option.value === (currentLang ?? '')) {
          item.classList.add('active')
        }
        item.textContent = option.label
        item.addEventListener('click', () => {
          this.setLanguage(option.value)
          this.closeLangMenu()
        })
        list.appendChild(item)
      }
    }

    renderItems('')
    searchInput.addEventListener('input', () => renderItems(searchInput.value))

    this.toolbar.querySelector('.notes-code-toolbar')?.appendChild(menu)
    this.langMenu = menu
    this.langBtn.classList.add('active')
    searchInput.focus()

    const onClickOutside = (event: MouseEvent) => {
      if (!menu.contains(event.target as Node) && event.target !== this.langBtn) {
        this.closeLangMenu()
      }
    }
    document.addEventListener('click', onClickOutside, { capture: true })
    this.menuCleanup = () => document.removeEventListener('click', onClickOutside, { capture: true })
  }

  private closeLangMenu(): void {
    this.menuCleanup?.()
    this.menuCleanup = null
    this.langMenu?.remove()
    this.langMenu = null
    this.langBtn.classList.remove('active')
  }

  private setLanguage(value: string): void {
    const pos = this.getPos()
    if (pos === undefined) return
    const tr = this.view.state.tr.setNodeMarkup(pos, undefined, {
      ...this.node.attrs,
      language: value || null,
    })
    this.view.dispatch(tr)
    this.view.focus()
  }
}

export const codeBlockNodeView: NodeViewConstructor = (node, view, getPos) =>
  new CodeBlockView(node, view, getPos)
