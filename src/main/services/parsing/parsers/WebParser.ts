import { readDocumentContent } from '../../knowledge'
import { BaseParser } from './BaseParser'
import { WebTrafilaturaParser } from './WebTrafilaturaParser'
import { WebMarkdownNegotiationParser } from './WebMarkdownNegotiationParser'
import type { ParseInput, ParserExtractedData } from '../types'

function extractFirstAbsoluteUrl(content: string): string | null {
  const match = content.match(/https?:\/\/[^\s)]+/)
  return match?.[0] ?? null
}

function isPlaceholder(content: string): boolean {
  return content.includes('当前版本仅保存链接占位内容')
}

export class WebParser extends BaseParser {
  readonly id = 'web'

  private readonly negotiationParser = new WebMarkdownNegotiationParser()
  private readonly trafilaturaParser = new WebTrafilaturaParser()

  supports(input: ParseInput): boolean {
    return input.document.fileType === 'web'
  }

  protected async extract(input: ParseInput): Promise<ParserExtractedData> {
    const contentResult = readDocumentContent(input.document.id)
    const raw = typeof contentResult.content === 'string' ? contentResult.content : ''

    if (!isPlaceholder(raw)) {
      return { rawText: raw }
    }

    if (!input.options?.allowWebLiveFetch) {
      return {
        rawText: raw,
        skipped: true,
        skipReason: 'WEB_PLACEHOLDER_NOT_INDEXABLE',
      }
    }

    const url = extractFirstAbsoluteUrl(raw)
    if (!url) {
      return {
        rawText: raw,
        skipped: true,
        skipReason: 'ERR_WEB_CONTENT_EMPTY',
      }
    }

    const strictContentType = input.options?.strictMarkdownNegotiation ?? true
    const negotiation = await this.negotiationParser.parse(url, strictContentType)
    if (negotiation) {
      return {
        rawText: negotiation.markdown,
        metadata: {
          parser: 'markdown-negotiation',
          url,
          status: negotiation.status,
          contentType: negotiation.contentType,
        },
      }
    }

    if (input.options?.allowWebFallback) {
      const fallback = await this.trafilaturaParser.parse(url)
      if (fallback) {
        return {
          rawText: fallback.markdown,
          metadata: {
            parser: 'trafilatura-fallback',
            url,
          },
        }
      }
    }

    return {
      rawText: raw,
      skipped: true,
      skipReason: input.options?.allowWebFallback
        ? 'ERR_WEB_FALLBACK_PARSE_FAILED'
        : 'ERR_MARKDOWN_NEGOTIATION_FAILED',
      metadata: { url },
    }
  }
}
