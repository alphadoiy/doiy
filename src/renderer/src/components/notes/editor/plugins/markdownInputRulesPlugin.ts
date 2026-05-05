import { InputRule, inputRules, textblockTypeInputRule, wrappingInputRule } from 'prosemirror-inputrules'
import { notesSchema } from '@/shared/editor/config'

export function createMarkdownInputRulesPlugin() {
  const taskListRule = new InputRule(/^[-*+]\s\[( |x|X)\]\s$/, (state, match, start, end) => {
    const checked = match[1].toLowerCase() === 'x'
    let tr = state.tr.delete(start, end)
    tr = tr.replaceSelectionWith(
      notesSchema.nodes.bullet_list.create(null, [
        notesSchema.nodes.list_item.create(
          { task: true, checked },
          notesSchema.nodes.paragraph.create(),
        ),
      ]),
    )
    return tr
  })

  const horizontalRuleRule = new InputRule(/^---$/, (state, _match, start, end) => {
    const hr = notesSchema.nodes.horizontal_rule.create()
    const paragraph = notesSchema.nodes.paragraph.create()
    const pos = start
    return state.tr.delete(start, end).insert(pos, hr).insert(pos + hr.nodeSize, paragraph)
  })

  return inputRules({
    rules: [
      wrappingInputRule(/^>\s$/, notesSchema.nodes.blockquote),
      textblockTypeInputRule(/^(#{1,6})\s$/, notesSchema.nodes.heading, (match) => ({ level: match[1].length })),
      wrappingInputRule(/^[-*+]\s$/, notesSchema.nodes.bullet_list),
      wrappingInputRule(/^(\d+)\.\s$/, notesSchema.nodes.ordered_list),
      textblockTypeInputRule(/^```([a-zA-Z0-9_-]+)?\s$/, notesSchema.nodes.code_block, (match) => ({ language: match[1] || null })),
      taskListRule,
      horizontalRuleRule,
    ],
  })
}

