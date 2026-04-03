import { createContext, useContext } from 'react'

export interface NotesEditorToolbarState {
  isBold: boolean
  isItalic: boolean
  isStrikethrough: boolean
  isCode: boolean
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
    undo: () => {},
    redo: () => {},
  },
}

export const NotesEditorContext = createContext<NotesEditorContextValue>(defaultContextValue)

export function useNotesEditorContext(): NotesEditorContextValue {
  return useContext(NotesEditorContext)
}
