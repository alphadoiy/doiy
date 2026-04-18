import { normalizeText } from '../normalizers/TextNormalizer'
import { splitMarkdownSections } from '../regionizers/MarkdownSectionRegionizer'
import type { DocumentParser, ParseInput, ParseResult, ParserExtractedData } from '../types'

export abstract class BaseParser implements DocumentParser {
  abstract readonly id: string
  abstract supports(input: ParseInput): boolean
  protected abstract extract(input: ParseInput): Promise<ParserExtractedData>

  async parse(input: ParseInput): Promise<ParseResult> {
    const extracted = await this.extract(input)
    const normalized = normalizeText(extracted.rawText)
    const skipped = extracted.skipped ?? false
    const skipReason = extracted.skipReason
    const regions = skipped
      ? []
      : (extracted.regions ?? splitMarkdownSections(normalized))

    return {
      documentId: input.document.id,
      documentName: input.document.originalName,
      text: extracted.textForIndex ?? normalized,
      regions,
      skipped,
      skipReason,
      metadata: extracted.metadata,
    }
  }
}

