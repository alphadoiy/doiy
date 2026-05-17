import { createBlockMarkdownParserStrategy } from './parser'
import type {
  MarkdownParserStrategy,
  MarkdownRuntime,
  MarkdownRuntimeCommand,
  MarkdownRuntimeListener,
  MarkdownRuntimeState,
} from './types'

export function createMarkdownRuntime(options: {
  initialText?: string
  parser?: MarkdownParserStrategy
} = {}): MarkdownRuntime {
  const parser = options.parser ?? createBlockMarkdownParserStrategy()
  const listeners = new Set<MarkdownRuntimeListener>()
  let state: MarkdownRuntimeState = parser.reset(options.initialText ?? '')

  const emit = () => {
    listeners.forEach((listener) => listener())
  }

  return {
    getSnapshot() {
      return state
    },

    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },

    dispatch(command: MarkdownRuntimeCommand) {
      const previousState = state

      switch (command.type) {
        case 'append':
          state = parser.append(state, command.text)
          break
        case 'reset':
          state = parser.reset(command.text ?? '')
          break
        case 'complete':
          state = parser.complete(state)
          break
        case 'reconcile':
          state = parser.reconcile(command.text)
          break
      }

      if (state !== previousState) emit()
    },
  }
}
