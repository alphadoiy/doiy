import type { DocumentParser, ParseInput, ParseResult } from './types'
import { MarkdownFileParser } from './parsers/MarkdownFileParser'
import { NoteParser } from './parsers/NoteParser'
import { PdfParser } from './parsers/PdfParser'
import { WebParser } from './parsers/WebParser'

export class DocumentParserRegistry {
  private readonly parsers: DocumentParser[] = []

  constructor(initialParsers?: DocumentParser[]) {
    if (initialParsers) {
      initialParsers.forEach((parser) => this.register(parser))
    }
  }

  register(parser: DocumentParser): void {
    this.parsers.push(parser)
  }

  resolve(input: ParseInput): DocumentParser {
    const parser = this.parsers.find((item) => item.supports(input))
    if (!parser) {
      throw new Error(`UNSUPPORTED_DOCUMENT_TYPE: ${input.document.fileType}`)
    }
    return parser
  }

  async parse(input: ParseInput): Promise<ParseResult> {
    const parser = this.resolve(input)
    return parser.parse(input)
  }
}

export function createDefaultDocumentParserRegistry(): DocumentParserRegistry {
  return new DocumentParserRegistry([
    new PdfParser(),
    new NoteParser(),
    new MarkdownFileParser(),
    new WebParser(),
  ])
}

