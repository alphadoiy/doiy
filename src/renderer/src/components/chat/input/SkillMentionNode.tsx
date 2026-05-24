import { BookMarked } from 'lucide-react'
import type {
  DOMConversionMap,
  DOMConversionOutput,
  DOMExportOutput,
  LexicalEditor,
  LexicalNode,
  NodeKey,
  SerializedLexicalNode,
  Spread,
} from 'lexical'
import { $applyNodeReplacement, DecoratorNode } from 'lexical'
import type { ReactNode } from 'react'

export type SerializedSkillMentionNode = Spread<
  {
    identifier: string
    label: string
    skillId: string
  },
  SerializedLexicalNode
>

function convertSkillMentionElement(domNode: HTMLElement): DOMConversionOutput | null {
  const skillId = domNode.getAttribute('data-skill-id')
  const identifier = domNode.getAttribute('data-skill-identifier')
  const label = domNode.getAttribute('data-skill-label') ?? domNode.textContent

  if (!skillId || !identifier || !label) return null

  return {
    node: $createSkillMentionNode({
      identifier,
      label,
      skillId,
    }),
  }
}

type SkillMentionProps = {
  identifier: string
  label: string
}

function skillMentionElement({ identifier, label }: SkillMentionProps) {
  return (
    <span
      className="chat-input-skill-mention"
      data-skill-identifier={identifier}
      contentEditable={false}
      spellCheck={false}
    >
      <BookMarked size={12} strokeWidth={1.8} aria-hidden="true" />
      <span className="chat-input-skill-mention-label">{label}</span>
    </span>
  )
}

export class SkillMentionNode extends DecoratorNode<ReactNode> {
  __identifier: string
  __label: string
  __skillId: string

  static getType(): string {
    return 'skill-mention'
  }

  static clone(node: SkillMentionNode): SkillMentionNode {
    return new SkillMentionNode(node.__skillId, node.__identifier, node.__label, node.__key)
  }

  static importJSON(serializedNode: SerializedSkillMentionNode): SkillMentionNode {
    return $createSkillMentionNode({
      identifier: serializedNode.identifier,
      label: serializedNode.label,
      skillId: serializedNode.skillId,
    })
  }

  static importDOM(): DOMConversionMap | null {
    return {
      span: (domNode: HTMLElement) => {
        if (!domNode.hasAttribute('data-skill-mention')) return null
        return {
          conversion: convertSkillMentionElement,
          priority: 1,
        }
      },
    }
  }

  constructor(skillId: string, identifier: string, label: string, key?: NodeKey) {
    super(key)
    this.__skillId = skillId
    this.__identifier = identifier
    this.__label = label
  }

  getSkillId(): string {
    return this.__skillId
  }

  getIdentifier(): string {
    return this.__identifier
  }

  getLabel(): string {
    return this.__label
  }

  createDOM(): HTMLElement {
    const element = document.createElement('span')
    element.dataset.skillMention = 'true'
    element.dataset.skillId = this.__skillId
    element.dataset.skillIdentifier = this.__identifier
    element.dataset.skillLabel = this.__label
    return element
  }

  updateDOM(): false {
    return false
  }

  exportDOM(): DOMExportOutput {
    const element = document.createElement('span')
    element.dataset.skillMention = 'true'
    element.dataset.skillId = this.__skillId
    element.dataset.skillIdentifier = this.__identifier
    element.dataset.skillLabel = this.__label
    element.textContent = this.getTextContent()
    return { element }
  }

  exportJSON(): SerializedSkillMentionNode {
    return {
      identifier: this.__identifier,
      label: this.__label,
      skillId: this.__skillId,
      type: 'skill-mention',
      version: 1,
    }
  }

  getTextContent(): string {
    return `@${this.__identifier}`
  }

  isInline(): true {
    return true
  }

  isKeyboardSelectable(): false {
    return false
  }

  decorate(_editor: LexicalEditor): ReactNode {
    return skillMentionElement({ identifier: this.__identifier, label: this.__label })
  }
}

export function $createSkillMentionNode(payload: {
  identifier: string
  label: string
  skillId: string
}): SkillMentionNode {
  return $applyNodeReplacement(
    new SkillMentionNode(payload.skillId, payload.identifier, payload.label),
  )
}

export function $isSkillMentionNode(
  node: LexicalNode | null | undefined,
): node is SkillMentionNode {
  return node instanceof SkillMentionNode
}
