import { HeadingNode, QuoteNode } from '@lexical/rich-text'
import { ListNode, ListItemNode } from '@lexical/list'
import { CodeNode, CodeHighlightNode } from '@lexical/code'
import { LinkNode } from '@lexical/link'

export const notesEditorTheme = {
  paragraph: 'notes-paragraph',
  heading: {
    h1: 'notes-h1',
    h2: 'notes-h2',
    h3: 'notes-h3',
  },
  list: {
    ul: 'notes-ul',
    ol: 'notes-ol',
    listitem: 'notes-li',
  },
  quote: 'notes-quote',
  code: 'notes-code',
  codeHighlight: {
    atrule: 'notes-token-atrule',
    attr: 'notes-token-attr',
    boolean: 'notes-token-boolean',
    builtin: 'notes-token-builtin',
    cdata: 'notes-token-cdata',
    char: 'notes-token-char',
    class: 'notes-token-class',
    'class-name': 'notes-token-class-name',
    comment: 'notes-token-comment',
    constant: 'notes-token-constant',
    deleted: 'notes-token-deleted',
    doctype: 'notes-token-doctype',
    entity: 'notes-token-entity',
    function: 'notes-token-function',
    important: 'notes-token-important',
    inserted: 'notes-token-inserted',
    keyword: 'notes-token-keyword',
    namespace: 'notes-token-namespace',
    number: 'notes-token-number',
    operator: 'notes-token-operator',
    prolog: 'notes-token-prolog',
    property: 'notes-token-property',
    punctuation: 'notes-token-punctuation',
    regex: 'notes-token-regex',
    selector: 'notes-token-selector',
    string: 'notes-token-string',
    symbol: 'notes-token-symbol',
    tag: 'notes-token-tag',
    url: 'notes-token-url',
    variable: 'notes-token-variable',
  },
}

export const notesEditorNodes = [
  HeadingNode,
  QuoteNode,
  ListNode,
  ListItemNode,
  CodeNode,
  CodeHighlightNode,
  LinkNode,
]
