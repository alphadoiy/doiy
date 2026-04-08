import { useEffect, useRef } from 'react'
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import { $getNodeByKey } from 'lexical'
import { $isCodeNode } from '@lexical/code'
import hljs from 'highlight.js/lib/common'
import { normalizeCodeLanguage } from '@/shared/editor/code-languages'
import { useToolbarState } from './toolbar-state'
import { setCodeBlockLanguageByKey } from './code-block-utils'

const MAX_SAMPLE_LENGTH = 5000
const MIN_SAMPLE_LENGTH = 24
const DETECT_DEBOUNCE_MS = 400

function hashCode(value: string): string {
  let hash = 0
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash << 5) - hash + value.charCodeAt(i)
    hash |= 0
  }
  return String(hash)
}

export function CodeLanguageAutoDetectPlugin() {
  const [editor] = useLexicalComposerContext()
  const toolbarState = useToolbarState()
  const lastDetectedHashRef = useRef('')
  const lastDetectedCodeBlockKeyRef = useRef('')

  useEffect(() => {
    const activeCodeBlockKey = toolbarState.activeCodeBlockKey
    if (!toolbarState.isInCodeBlock || toolbarState.currentCodeLanguage || !activeCodeBlockKey) {
      return
    }

    if (lastDetectedCodeBlockKeyRef.current !== activeCodeBlockKey) {
      lastDetectedCodeBlockKeyRef.current = activeCodeBlockKey
      lastDetectedHashRef.current = ''
    }

    const timer = window.setTimeout(() => {
      const codeText = editor.getEditorState().read(() => {
        const node = $getNodeByKey(activeCodeBlockKey)
        if (!$isCodeNode(node)) {
          return ''
        }
        return node.getTextContent()
      })

      if (codeText.length < MIN_SAMPLE_LENGTH) {
        return
      }

      const sample = codeText.slice(0, MAX_SAMPLE_LENGTH)
      if (!sample.trim()) {
        return
      }

      const nextHash = hashCode(`${activeCodeBlockKey}:${sample}`)
      if (lastDetectedHashRef.current === nextHash) {
        return
      }

      let detectedLanguage = ''
      try {
        const detected = hljs.highlightAuto(sample)
        detectedLanguage = normalizeCodeLanguage(detected.language)
      } catch {
        detectedLanguage = ''
      }

      lastDetectedHashRef.current = nextHash

      if (detectedLanguage) {
        setCodeBlockLanguageByKey(editor, activeCodeBlockKey, detectedLanguage)
      }
    }, DETECT_DEBOUNCE_MS)

    return () => {
      window.clearTimeout(timer)
    }
  }, [
    editor,
    toolbarState.activeCodeBlockKey,
    toolbarState.currentCodeLanguage,
    toolbarState.isInCodeBlock,
  ])

  return null
}
