import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import { ChevronDown, Copy, Check } from 'lucide-react'
import { $getNodeByKey, $nodesOfType } from 'lexical'
import { CodeNode, $isCodeNode } from '@lexical/code'
import { CODE_LANGUAGE_OPTIONS, getCodeLanguageLabel } from '@/shared/editor/code-languages'
import { useNotesEditorContext } from './context'

interface CodeBlockItem {
  key: string
  language: string
  top: number
  left: number
  width: number
}

const toolbarButtonClassName =
  'inline-flex h-6 items-center gap-1 rounded-md border border-[var(--kb-menu-border)] bg-[color-mix(in_srgb,var(--kb-menu-bg)_92%,transparent)] px-2 text-[12px] leading-none text-[var(--on-surface-variant)] transition-[color,border-color,background-color,transform] duration-[120ms] hover:border-[var(--kb-border)] hover:bg-[var(--kb-hover)] hover:text-[var(--on-surface)]'

const languageItemBaseClassName =
  'flex w-full items-center justify-start rounded-md bg-transparent px-2 py-[7px] text-[13px] leading-[1.2] text-[var(--on-surface-variant)] transition-[background-color,color] duration-[120ms] hover:bg-[var(--kb-hover)] hover:text-[var(--on-surface)]'

export function CodeBlockLanguageMenuPlugin() {
  const [editor] = useLexicalComposerContext()
  const { commands } = useNotesEditorContext()
  const [codeBlocks, setCodeBlocks] = useState<Array<CodeBlockItem>>([])
  const [openMenuKey, setOpenMenuKey] = useState<string | null>(null)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const containerRefs = useRef<Record<string, HTMLDivElement | null>>({})
  const codeBlocksSignatureRef = useRef('')

  useEffect(() => {
    const syncCodeBlocks = () => {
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

        setCodeBlocks(nextCodeBlocks)
        setOpenMenuKey((current) => (current && !nextCodeBlocks.some((item) => item.key === current) ? null : current))
        setCopiedKey((current) => (current && !nextCodeBlocks.some((item) => item.key === current) ? null : current))
      })
    }

    const syncCodeBlocksIfChanged = () => {
      let shouldSync = true
      editor.getEditorState().read(() => {
        const signature = $nodesOfType(CodeNode)
          .map((node) => `${node.getKey()}|${node.getLanguage() ?? ''}`)
          .join(',')

        if (signature === codeBlocksSignatureRef.current) {
          shouldSync = false
          return
        }

        codeBlocksSignatureRef.current = signature
      })

      if (shouldSync) {
        syncCodeBlocks()
      }
    }

    syncCodeBlocksIfChanged()

    const unregisterUpdateListener = editor.registerUpdateListener(() => {
      syncCodeBlocksIfChanged()
    })

    window.addEventListener('resize', syncCodeBlocks)
    window.addEventListener('scroll', syncCodeBlocks, true)

    return () => {
      unregisterUpdateListener()
      window.removeEventListener('resize', syncCodeBlocks)
      window.removeEventListener('scroll', syncCodeBlocks, true)
    }
  }, [editor])

  useEffect(() => {
    if (!openMenuKey) {
      return
    }

    const onPointerDown = (event: PointerEvent) => {
      const container = containerRefs.current[openMenuKey]
      if (container && !container.contains(event.target as Node)) {
        setOpenMenuKey(null)
      }
    }

    const onFocusIn = (event: FocusEvent) => {
      const container = containerRefs.current[openMenuKey]
      if (container && !container.contains(event.target as Node)) {
        setOpenMenuKey(null)
      }
    }

    const onEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenMenuKey(null)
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
  }, [openMenuKey])

  const dropdowns = useMemo(
    () =>
      codeBlocks.flatMap((codeBlock) => {
        const currentLabel = getCodeLanguageLabel(codeBlock.language)
        const isOpen = openMenuKey === codeBlock.key
        const isCopied = copiedKey === codeBlock.key

        const handleCopy = async () => {
          const codeText = editor.getEditorState().read(() => {
            const node = $getNodeByKey(codeBlock.key)
            if (!$isCodeNode(node)) {
              return ''
            }
            return node.getTextContent()
          })

          if (!codeText) {
            return
          }

          await navigator.clipboard.writeText(codeText)
          setCopiedKey(codeBlock.key)
          window.setTimeout(() => {
            setCopiedKey((current) => (current === codeBlock.key ? null : current))
          }, 1200)
        }

        return createPortal(
          <div
            ref={(node) => {
              containerRefs.current[codeBlock.key] = node
            }}
            className="fixed z-10"
            style={{
              top: codeBlock.top + 8,
              left: codeBlock.left + 8,
              width: Math.max(codeBlock.width - 16, 0),
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                className={toolbarButtonClassName}
                onClick={() => setOpenMenuKey((current) => (current === codeBlock.key ? null : codeBlock.key))}
              >
                <span>{currentLabel}</span>
                <ChevronDown size={13} className={isOpen ? 'rotate-180 transition-transform' : 'transition-transform'} />
              </button>

              <button type="button" className={toolbarButtonClassName} onClick={handleCopy}>
                {isCopied ? <Check size={13} /> : <Copy size={13} />}
                <span>{isCopied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>

            {isOpen && (
              <div className="mt-1.5 w-[220px] rounded-[10px] border border-[var(--kb-menu-border)] bg-[var(--kb-menu-bg)] p-1.5 shadow-[0_8px_32px_rgba(0,0,0,0.3),0_2px_8px_rgba(0,0,0,0.15)] backdrop-blur-[20px]">
                <button
                  type="button"
                  className={`${languageItemBaseClassName} ${!codeBlock.language ? 'bg-[var(--kb-active)] text-[var(--on-surface)]' : ''}`}
                  onClick={() => {
                    commands.clearCodeBlockLanguageByKey(codeBlock.key)
                    setOpenMenuKey(null)
                  }}
                >
                  Auto Detect
                </button>

                <div className="mx-0.5 my-1.5 h-px bg-[var(--kb-border)]" />

                <div className="max-h-[240px] overflow-y-auto">
                  {CODE_LANGUAGE_OPTIONS.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      className={`${languageItemBaseClassName} ${codeBlock.language === option.value ? 'bg-[var(--kb-active)] text-[var(--on-surface)]' : ''}`}
                      onClick={() => {
                        commands.setCodeBlockLanguageByKey(codeBlock.key, option.value)
                        setOpenMenuKey(null)
                      }}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>,
          document.body,
          codeBlock.key,
        )
      }),
    [codeBlocks, commands, copiedKey, editor, openMenuKey],
  )

  return <>{dropdowns}</>
}
