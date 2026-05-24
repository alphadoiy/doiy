import { mergeRegister } from '@lexical/utils'
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import {
  $getRoot,
  $getSelection,
  $isRangeSelection,
  $isTextNode,
  COMMAND_PRIORITY_HIGH,
  KEY_DOWN_COMMAND,
} from 'lexical'
import { useEffect } from 'react'
import type { AgentSkill } from '@/shared/ipc'
import { registerSkillMentionCommands } from './commands'

export type MentionState = {
  query: string
  trigger: '@' | '/'
}

type SkillMentionPluginProps = {
  onMentionStateChange: (state: MentionState | null) => void
  onSubmit: (text: string) => void
  onTextChange: (text: string) => void
  skills: AgentSkill[]
}

function getMentionStateFromSelection(): MentionState | null {
  const selection = $getSelection()
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) return null

  const anchor = selection.anchor
  const anchorNode = anchor.getNode()
  if (!$isTextNode(anchorNode)) return null

  const beforeCursor = anchorNode.getTextContent().slice(0, anchor.offset)
  const match = /(^|\s)([@/])([\p{L}\p{N}_-]{0,48})$/u.exec(beforeCursor)
  if (!match) return null

  return {
    query: match[3] ?? '',
    trigger: match[2] === '/' ? '/' : '@',
  }
}

export default function SkillMentionPlugin({
  onMentionStateChange,
  onSubmit,
  onTextChange,
  skills: _skills,
}: SkillMentionPluginProps) {
  const [editor] = useLexicalComposerContext()

  useEffect(() => registerSkillMentionCommands(editor), [editor])

  useEffect(() => {
    return editor.registerUpdateListener(({ editorState }) => {
      editorState.read(() => {
        onTextChange($getRoot().getTextContent())
        onMentionStateChange(getMentionStateFromSelection())
      })
    })
  }, [editor, onMentionStateChange, onTextChange])

  useEffect(() => {
    return mergeRegister(
      editor.registerCommand(
        KEY_DOWN_COMMAND,
        (event) => {
          if (event.key === 'Escape') {
            onMentionStateChange(null)
            return false
          }

          if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return false

          event.preventDefault()
          editor.update(() => {
            const text = $getRoot().getTextContent()
            onSubmit(text)
            $getRoot().clear()
            onMentionStateChange(null)
          })
          return true
        },
        COMMAND_PRIORITY_HIGH,
      ),
    )
  }, [editor, onMentionStateChange, onSubmit])

  return null
}
