import { $getRoot } from 'lexical'
import { LexicalComposer } from '@lexical/react/LexicalComposer'
import { ContentEditable } from '@lexical/react/LexicalContentEditable'
import { HistoryPlugin } from '@lexical/react/LexicalHistoryPlugin'
import { LexicalErrorBoundary } from '@lexical/react/LexicalErrorBoundary'
import { PlainTextPlugin } from '@lexical/react/LexicalPlainTextPlugin'
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  type CSSProperties,
} from 'react'
import type { AgentSkill } from '@/shared/ipc'
import { SkillMentionNode } from './SkillMentionNode'
import SkillMentionPlugin, { type MentionState } from './SkillMentionPlugin'
import {
  CLEAR_SKILL_MENTIONS_COMMAND,
  INSERT_SKILL_MENTION_COMMAND,
  REMOVE_MENTION_TRIGGER_COMMAND,
  REMOVE_SKILL_MENTION_COMMAND,
} from './commands'

export type InputEditorHandle = {
  clearSkillMentions: () => void
  focus: () => void
  insertSkillMention: (skill: AgentSkill, options?: { replaceTrigger?: boolean }) => void
  removeSkillMention: (skillId: string) => void
  removeMentionTrigger: () => void
  submit: () => void
}

type InputEditorProps = {
  autoFocus?: boolean
  editorClassName?: string
  fontSize: string
  maxHeight: number
  minHeight: number
  onMentionStateChange: (state: MentionState | null) => void
  onSubmit: (text: string) => void
  onTextChange: (text: string) => void
  paddingBottom: string
  paddingTop: string
  paddingX: string
  placeholder: string
  skills: AgentSkill[]
}

function EditorBridge({
  autoFocus,
  editorRef,
  onReady,
  onSubmit,
}: {
  autoFocus?: boolean
  editorRef: React.MutableRefObject<HTMLDivElement | null>
  onReady: (editor: ReturnType<typeof useLexicalComposerContext>[0]) => void
  onSubmit: (text: string) => void
}) {
  const [editor] = useLexicalComposerContext()

  useEffect(() => {
    onReady(editor)
  }, [editor, onReady])

  useEffect(() => {
    if (!autoFocus) return
    const id = window.requestAnimationFrame(() => editor.focus())
    return () => window.cancelAnimationFrame(id)
  }, [autoFocus, editor])

  useEffect(() => {
    const node = editorRef.current
    if (!node) return

    const handleSubmitClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null
      if (!target?.closest('[data-chat-input-submit="true"]')) return
      event.preventDefault()
      editor.update(() => {
        const text = $getRoot().getTextContent()
        onSubmit(text)
        $getRoot().clear()
      })
    }

    node.addEventListener('click', handleSubmitClick)
    return () => node.removeEventListener('click', handleSubmitClick)
  }, [editor, editorRef, onSubmit])

  return null
}

const InputEditor = forwardRef<InputEditorHandle, InputEditorProps>(function InputEditor(
  {
    autoFocus = false,
    editorClassName = '',
    fontSize,
    maxHeight,
    minHeight,
    onMentionStateChange,
    onSubmit,
    onTextChange,
    paddingBottom,
    paddingTop,
    paddingX,
    placeholder,
    skills,
  },
  ref,
) {
  const rootRef = useRef<HTMLDivElement | null>(null)
  const lexicalEditorRef = useRef<ReturnType<typeof useLexicalComposerContext>[0] | null>(null)

  const initialConfig = useMemo(
    () => ({
      namespace: 'DoiyChatInput',
      nodes: [SkillMentionNode],
      onError(error: Error) {
        throw error
      },
      theme: {
        paragraph: 'chat-input-paragraph',
      },
    }),
    [],
  )

  useImperativeHandle(ref, () => ({
    clearSkillMentions: () => {
      lexicalEditorRef.current?.dispatchCommand(CLEAR_SKILL_MENTIONS_COMMAND, undefined)
      lexicalEditorRef.current?.focus()
    },
    focus: () => lexicalEditorRef.current?.focus(),
    insertSkillMention: (skill, options) => {
      lexicalEditorRef.current?.dispatchCommand(INSERT_SKILL_MENTION_COMMAND, {
        replaceTrigger: options?.replaceTrigger,
        skill,
      })
      lexicalEditorRef.current?.focus()
    },
    removeSkillMention: (skillId) => {
      lexicalEditorRef.current?.dispatchCommand(REMOVE_SKILL_MENTION_COMMAND, skillId)
      lexicalEditorRef.current?.focus()
    },
    removeMentionTrigger: () => {
      lexicalEditorRef.current?.dispatchCommand(REMOVE_MENTION_TRIGGER_COMMAND, undefined)
      lexicalEditorRef.current?.focus()
    },
    submit: () => {
      lexicalEditorRef.current?.update(() => {
        const text = $getRoot().getTextContent()
        onSubmit(text)
        $getRoot().clear()
      })
    },
  }), [onSubmit])

  const editorStyle: CSSProperties = {
    fontSize,
    maxHeight,
    minHeight,
    paddingBottom,
    paddingLeft: paddingX,
    paddingRight: paddingX,
    paddingTop,
  }

  return (
    <div ref={rootRef} className={`chat-input-editor ${editorClassName}`} style={{ maxHeight, minHeight }}>
      <LexicalComposer initialConfig={initialConfig}>
        <PlainTextPlugin
          contentEditable={
            <ContentEditable
              className="chat-input-content"
              spellCheck={false}
              style={editorStyle}
            />
          }
          placeholder={
            <div className="chat-input-placeholder" style={editorStyle}>
              {placeholder}
            </div>
          }
          ErrorBoundary={LexicalErrorBoundary}
        />
        <HistoryPlugin />
        <SkillMentionPlugin
          onMentionStateChange={onMentionStateChange}
          onSubmit={onSubmit}
          onTextChange={onTextChange}
          skills={skills}
        />
        <EditorBridge
          autoFocus={autoFocus}
          editorRef={rootRef}
          onReady={(editor) => {
            lexicalEditorRef.current = editor
          }}
          onSubmit={onSubmit}
        />
      </LexicalComposer>
    </div>
  )
})

export default InputEditor
