import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react'
import { createPortal } from 'react-dom'
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import { ChevronDown, Copy, Check } from 'lucide-react'
import { $getNodeByKey, $nodesOfType, type LexicalEditor } from 'lexical'
import { CodeNode, $isCodeNode } from '@lexical/code'
import { CODE_LANGUAGE_OPTIONS, getCodeLanguageLabel } from '@/shared/editor/code-languages'
import { setCodeBlockLanguageByKey, clearCodeBlockLanguageByKey } from './code-block-utils'

interface CodeBlockItem {
  key: string
  language: string
  top: number
  left: number
  width: number
}

const toolbarButtonClassName = 'notes-code-toolbar-btn'
const languageItemBaseClassName = 'notes-code-language-item'

type NullableKeySetter = Dispatch<SetStateAction<string | null>>

function buildPositionSignature(items: CodeBlockItem[]): string {
  return items
    .map((item) => {
      const top = Math.round(item.top)
      const left = Math.round(item.left)
      const width = Math.round(item.width)
      return `${item.key}|${item.language}|${top}|${left}|${width}`
    })
    .join(';')
}

function useCodeBlocks(
  editor: LexicalEditor,
  setOpenMenuKey: NullableKeySetter,
  setCopiedKey: NullableKeySetter,
): Array<CodeBlockItem> {
  const [codeBlocks, setCodeBlocks] = useState<Array<CodeBlockItem>>([])
  const signatureRef = useRef('')
  const rafIdRef = useRef<number | null>(null)

  const syncCodeBlocks = useCallback(() => {
    editor.getEditorState().read(() => {
      const nextCodeBlocks = $nodesOfType(CodeNode).flatMap((node) => {
        const element = editor.getElementByKey(node.getKey())
        if (!element) {
          return []
        }

        const rect = element.getBoundingClientRect()
        return [
          {
            key: node.getKey(),
            language: node.getLanguage() ?? '',
            top: rect.top,
            left: rect.left,
            width: rect.width,
          },
        ]
      })

      const nextSignature = buildPositionSignature(nextCodeBlocks)
      if (nextSignature !== signatureRef.current) {
        signatureRef.current = nextSignature
        setCodeBlocks(nextCodeBlocks)
      }

      setOpenMenuKey((current) =>
        current && !nextCodeBlocks.some((item) => item.key === current) ? null : current,
      )
      setCopiedKey((current) =>
        current && !nextCodeBlocks.some((item) => item.key === current) ? null : current,
      )
    })
  }, [editor, setCopiedKey, setOpenMenuKey])

  const scheduleSyncCodeBlocks = useCallback(() => {
    if (rafIdRef.current !== null) {
      return
    }

    rafIdRef.current = window.requestAnimationFrame(() => {
      rafIdRef.current = null
      syncCodeBlocks()
    })
  }, [syncCodeBlocks])

  useEffect(() => {
    const unregisterUpdateListener = editor.registerUpdateListener(() => {
      scheduleSyncCodeBlocks()
    })

    window.addEventListener('resize', scheduleSyncCodeBlocks)
    window.addEventListener('scroll', scheduleSyncCodeBlocks, true)
    scheduleSyncCodeBlocks()

    return () => {
      unregisterUpdateListener()
      window.removeEventListener('resize', scheduleSyncCodeBlocks)
      window.removeEventListener('scroll', scheduleSyncCodeBlocks, true)

      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current)
      }
    }
  }, [editor, scheduleSyncCodeBlocks])

  return codeBlocks
}

function useDismissibleMenu(
  openMenuKey: string | null,
  containerRefs: MutableRefObject<Record<string, HTMLDivElement | null>>,
  onClose: () => void,
): void {
  useEffect(() => {
    if (!openMenuKey) {
      return
    }

    const onPointerDown = (event: PointerEvent) => {
      const container = containerRefs.current[openMenuKey]
      if (container && !container.contains(event.target as Node)) {
        onClose()
      }
    }

    const onFocusIn = (event: FocusEvent) => {
      const container = containerRefs.current[openMenuKey]
      if (container && !container.contains(event.target as Node)) {
        onClose()
      }
    }

    const onEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }

    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('focusin', onFocusIn)
    window.addEventListener('keydown', onEsc)

    return () => {
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('focusin', onFocusIn)
      window.removeEventListener('keydown', onEsc)
    }
  }, [containerRefs, onClose, openMenuKey])
}

function useCopyCodeBlock(editor: LexicalEditor, setCopiedKey: NullableKeySetter) {
  return useCallback(
    async (codeBlockKey: string) => {
      const codeText = editor.getEditorState().read(() => {
        const node = $getNodeByKey(codeBlockKey)
        if (!$isCodeNode(node)) {
          return ''
        }
        return node.getTextContent()
      })

      if (!codeText) {
        return
      }

      await navigator.clipboard.writeText(codeText)
      setCopiedKey(codeBlockKey)
      window.setTimeout(() => {
        setCopiedKey((current) => (current === codeBlockKey ? null : current))
      }, 1200)
    },
    [editor, setCopiedKey],
  )
}

export function CodeBlockLanguageMenuPlugin() {
  const [editor] = useLexicalComposerContext()
  const [openMenuKey, setOpenMenuKey] = useState<string | null>(null)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const containerRefs = useRef<Record<string, HTMLDivElement | null>>({})

  const codeBlocks = useCodeBlocks(editor, setOpenMenuKey, setCopiedKey)
  const closeMenu = useCallback(() => {
    setOpenMenuKey(null)
  }, [])
  const copyCodeBlock = useCopyCodeBlock(editor, setCopiedKey)

  useDismissibleMenu(openMenuKey, containerRefs, closeMenu)

  const dropdowns = useMemo(
    () =>
      codeBlocks.flatMap((codeBlock) => {
        const currentLabel = getCodeLanguageLabel(codeBlock.language)
        const isOpen = openMenuKey === codeBlock.key
        const isCopied = copiedKey === codeBlock.key

        return createPortal(
          <div
            ref={(node) => {
              containerRefs.current[codeBlock.key] = node
            }}
            className="pointer-events-none fixed z-10"
            style={{
              top: codeBlock.top + 8,
              left: codeBlock.left + 8,
              width: Math.max(codeBlock.width - 16, 0),
            }}
          >
            <div className="notes-code-toolbar">
              <div className="pointer-events-auto absolute left-0 top-0">
                <div className="relative">
                  <button
                    type="button"
                    className={toolbarButtonClassName}
                    onClick={() => setOpenMenuKey((current) => (current === codeBlock.key ? null : codeBlock.key))}
                  >
                    <span>{currentLabel}</span>
                    <ChevronDown size={13} className={isOpen ? 'rotate-180 transition-transform' : 'transition-transform'} />
                  </button>

                  {isOpen && (
                    <div className="notes-code-language-menu absolute left-0 top-[calc(100%+6px)]">
                      <button
                        type="button"
                        className={`${languageItemBaseClassName} ${!codeBlock.language ? 'bg-[var(--kb-active)] text-[var(--on-surface)]' : ''}`}
                        onClick={() => {
                          clearCodeBlockLanguageByKey(editor, codeBlock.key)
                          setOpenMenuKey(null)
                        }}
                      >
                        Auto Detect
                      </button>

                      <div className="notes-code-language-separator" />

                      <div className="notes-code-language-list">
                        {CODE_LANGUAGE_OPTIONS.map((option) => (
                          <button
                            key={option.value}
                            type="button"
                            className={`${languageItemBaseClassName} ${codeBlock.language === option.value ? 'bg-[var(--kb-active)] text-[var(--on-surface)]' : ''}`}
                            onClick={() => {
                              setCodeBlockLanguageByKey(editor, codeBlock.key, option.value)
                              setOpenMenuKey(null)
                            }}
                          >
                            {option.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <button
                type="button"
                className={`pointer-events-auto absolute right-0 top-0 ${toolbarButtonClassName}`}
                onClick={() => void copyCodeBlock(codeBlock.key)}
              >
                {isCopied ? <Check size={13} /> : <Copy size={13} />}
                <span>{isCopied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>,
          document.body,
          codeBlock.key,
        )
      }),
    [codeBlocks, copiedKey, copyCodeBlock, editor, openMenuKey],
  )

  return <>{dropdowns}</>
}
