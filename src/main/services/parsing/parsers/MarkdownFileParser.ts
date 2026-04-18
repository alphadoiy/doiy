import { readDocumentContent } from '../../knowledge'
import { BaseParser } from './BaseParser'
import type { ParseInput, ParserExtractedData } from '../types'

export class MarkdownFileParser extends BaseParser {
  readonly id = 'markdown-file'

  supports(input: ParseInput): boolean {
    return input.document.fileType === 'md'
  }

  protected async extract(input: ParseInput): Promise<ParserExtractedData> {
    const contentResult = readDocumentContent(input.document.id)
    const rawText = typeof contentResult.content === 'string' ? contentResult.content : ''
    return { rawText }
  }
}

