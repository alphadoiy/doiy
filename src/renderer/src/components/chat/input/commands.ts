import { $wrapNodeInElement } from '@lexical/utils'
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $insertNodes,
  $isElementNode,
  $isRangeSelection,
  $isRootOrShadowRoot,
  $isTextNode,
  COMMAND_PRIORITY_HIGH,
  createCommand,
  type LexicalCommand,
  type LexicalEditor,
  type LexicalNode,
} from 'lexical'
import type { AgentSkill } from '@/shared/ipc'
import { $createSkillMentionNode, $isSkillMentionNode } from './SkillMentionNode'

export type InsertSkillMentionPayload = {
  replaceTrigger?: boolean
  skill: Pick<AgentSkill, 'id' | 'identifier' | 'name'>
}

export const INSERT_SKILL_MENTION_COMMAND: LexicalCommand<InsertSkillMentionPayload> =
  createCommand('INSERT_SKILL_MENTION_COMMAND')

export const REMOVE_SKILL_MENTION_COMMAND: LexicalCommand<string> = createCommand(
  'REMOVE_SKILL_MENTION_COMMAND',
)

export const CLEAR_SKILL_MENTIONS_COMMAND: LexicalCommand<void> = createCommand(
  'CLEAR_SKILL_MENTIONS_COMMAND',
)

export const REMOVE_MENTION_TRIGGER_COMMAND: LexicalCommand<void> = createCommand(
  'REMOVE_MENTION_TRIGGER_COMMAND',
)

function findTriggerRange(text: string, offset: number): { start: number; end: number } | null {
  const beforeCursor = text.slice(0, offset)
  const match = /(^|\s)([@/])([\p{L}\p{N}_-]{0,48})$/u.exec(beforeCursor)
  if (!match || match.index === undefined) return null
  const prefix = match[1] ?? ''
  return {
    end: offset,
    start: match.index + prefix.length,
  }
}

function insertSkillMention(payload: InsertSkillMentionPayload) {
  const selection = $getSelection()
  if (!$isRangeSelection(selection)) return

  if (payload.replaceTrigger && selection.isCollapsed()) {
    const anchor = selection.anchor
    const anchorNode = anchor.getNode()
    if ($isTextNode(anchorNode)) {
      const range = findTriggerRange(anchorNode.getTextContent(), anchor.offset)
      if (range) {
        selection.setTextNodeRange(anchorNode, range.start, anchorNode, range.end)
      }
    }
  }

  const nodes = []
  if (!payload.replaceTrigger && selection.isCollapsed()) {
    const anchorNode = selection.anchor.getNode()
    if ($isTextNode(anchorNode)) {
      const text = anchorNode.getTextContent()
      const previous = text[selection.anchor.offset - 1]
      if (previous && !/\s/.test(previous)) nodes.push($createTextNode(' '))
    }
  }

  const mentionNode = $createSkillMentionNode({
    identifier: payload.skill.identifier,
    label: payload.skill.name,
    skillId: payload.skill.id,
  })
  nodes.push(mentionNode, $createTextNode(' '))
  $insertNodes(nodes)

  if ($isRootOrShadowRoot(mentionNode.getParentOrThrow())) {
    $wrapNodeInElement(mentionNode, $createParagraphNode).selectEnd()
  }
}

function removeMentionTrigger() {
  const selection = $getSelection()
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) return

  const anchor = selection.anchor
  const anchorNode = anchor.getNode()
  if (!$isTextNode(anchorNode)) return

  const range = findTriggerRange(anchorNode.getTextContent(), anchor.offset)
  if (!range) return

  selection.setTextNodeRange(anchorNode, range.start, anchorNode, range.end)
  selection.removeText()
}

function visitSkillMentions(
  node: LexicalNode,
  visitor: (node: ReturnType<typeof $createSkillMentionNode>) => void,
) {
  if ($isSkillMentionNode(node)) {
    visitor(node)
    return
  }

  if ($isElementNode(node)) {
    node.getChildren().forEach((child) => visitSkillMentions(child, visitor))
  }
}

export function getSkillMentionIdsFromEditor(): string[] {
  const ids: string[] = []
  visitSkillMentions($getRoot(), (node) => {
    ids.push(node.getSkillId())
  })
  return Array.from(new Set(ids))
}

export function registerSkillMentionCommands(editor: LexicalEditor): () => void {
  const unregisterInsert = editor.registerCommand(
    INSERT_SKILL_MENTION_COMMAND,
    (payload) => {
      editor.update(() => insertSkillMention(payload))
      return true
    },
    COMMAND_PRIORITY_HIGH,
  )

  const unregisterRemove = editor.registerCommand(
    REMOVE_SKILL_MENTION_COMMAND,
    (skillId) => {
      editor.update(() => {
        visitSkillMentions($getRoot(), (node) => {
          if (node.getSkillId() === skillId) node.remove()
        })
      })
      return true
    },
    COMMAND_PRIORITY_HIGH,
  )

  const unregisterClear = editor.registerCommand(
    CLEAR_SKILL_MENTIONS_COMMAND,
    () => {
      editor.update(() => {
        visitSkillMentions($getRoot(), (node) => node.remove())
      })
      return true
    },
    COMMAND_PRIORITY_HIGH,
  )

  const unregisterRemoveTrigger = editor.registerCommand(
    REMOVE_MENTION_TRIGGER_COMMAND,
    () => {
      editor.update(removeMentionTrigger)
      return true
    },
    COMMAND_PRIORITY_HIGH,
  )

  return () => {
    unregisterInsert()
    unregisterRemove()
    unregisterClear()
    unregisterRemoveTrigger()
  }
}
