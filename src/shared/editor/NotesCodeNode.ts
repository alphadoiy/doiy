import { $createParagraphNode, type NodeKey, type ParagraphNode, type RangeSelection } from 'lexical'
import { CodeNode, type SerializedCodeNode } from '@lexical/code'

export class NotesCodeNode extends CodeNode {
  static getType(): string {
    return 'code'
  }

  static clone(node: NotesCodeNode): NotesCodeNode {
    return new NotesCodeNode(node.getLanguage(), node.getTheme(), node.getKey())
  }

  static importJSON(serializedNode: SerializedCodeNode): NotesCodeNode {
    return new NotesCodeNode().updateFromJSON(serializedNode)
  }

  constructor(language?: string | null, theme?: string | null, key?: NodeKey) {
    super(language, key)
    this.__theme = theme || undefined
  }

  insertNewAfter(_selection: RangeSelection, restoreSelection = true): ParagraphNode {
    const newElement = $createParagraphNode()
    this.insertAfter(newElement, restoreSelection)
    return newElement
  }
}
