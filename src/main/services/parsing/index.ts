import { createDefaultDocumentParserRegistry } from './DocumentParserRegistry'

let parserRegistry: ReturnType<typeof createDefaultDocumentParserRegistry> | null = null

export function getDocumentParserRegistry(): ReturnType<typeof createDefaultDocumentParserRegistry> {
  if (!parserRegistry) {
    parserRegistry = createDefaultDocumentParserRegistry()
  }
  return parserRegistry
}

export type { ParseInput, ParseResult, DocumentParser } from './types'
export { DocumentParserRegistry, createDefaultDocumentParserRegistry } from './DocumentParserRegistry'

