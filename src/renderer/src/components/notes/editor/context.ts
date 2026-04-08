import { createContext, useContext } from 'react'

export interface NotesEditorToolbarState {
  isBold: boolean
  isItalic: boolean
  isStrikethrough: boolean
  isCode: boolean
  isInCodeBlock: boolean
  currentCodeLanguage: string
  activeCodeBlockKey: string | null
}

export interface NotesEditorCommands {
  formatBold: () => void
  formatItalic: () => void
  formatStrikethrough: () => void
  formatInlineCode: () => void
  formatHeading: (level: 'h1' | 'h2' | 'h3') => void
  formatBulletList: () => void
  formatOrderedList: () => void
  formatQuote: () => void
  formatCodeBlock: () => void
  setCodeBlockLanguage: (language: string) => void
  setCodeBlockLanguageByKey: (codeBlockKey: string, language: string) => void
  clearCodeBlockLanguage: () => void
  clearCodeBlockLanguageByKey: (codeBlockKey: string) => void
  undo: () => void
  redo: () => void
}

export interface NotesEditorContextValue {
  toolbarState: NotesEditorToolbarState
  commands: NotesEditorCommands
}

const defaultContextValue: NotesEditorContextValue = {
  toolbarState: {
    isBold: false,
    isItalic: false,
    isStrikethrough: false,
    isCode: false,
    isInCodeBlock: false,
    currentCodeLanguage: '',
    activeCodeBlockKey: null,
  },
  commands: {
    formatBold: () => {},
    formatItalic: () => {},
    formatStrikethrough: () => {},
    formatInlineCode: () => {},
    formatHeading: () => {},
    formatBulletList: () => {},
    formatOrderedList: () => {},
    formatQuote: () => {},
    formatCodeBlock: () => {},
    setCodeBlockLanguage: () => {},
    setCodeBlockLanguageByKey: () => {},
    clearCodeBlockLanguage: () => {},
    clearCodeBlockLanguageByKey: () => {},
    undo: () => {},
    redo: () => {},
  },
}

export const NotesEditorContext = createContext<NotesEditorContextValue>(defaultContextValue)

export function useNotesEditorContext(): NotesEditorContextValue {
  return useContext(NotesEditorContext)
}
