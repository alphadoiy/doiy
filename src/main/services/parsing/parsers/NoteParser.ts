import { lexicalJsonToMarkdown } from '@/shared/editor/config'
import { readDocumentContent } from '../../knowledge'
import { BaseParser } from './BaseParser'
import type { ParseInput, ParserExtractedData } from '../types'

export class NoteParser extends BaseParser {
  readonly id = 'note'

  supports(input: ParseInput): boolean {
    return input.document.fileType === 'note'
  }

  protected async extract(input: ParseInput): Promise<ParserExtractedData> {
    const contentResult = readDocumentContent(input.document.id)
    const rawNote = typeof contentResult.content === 'string' ? contentResult.content : ''
    const rawText = lexicalJsonToMarkdown(rawNote)
    return { rawText }
  }
}

