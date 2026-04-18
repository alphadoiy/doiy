import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { getDocumentFilePath } from '../../knowledge'
import { getLogger } from '../../logging/LoggerService'
import { normalizeText } from '../normalizers/TextNormalizer'
import { BaseParser } from './BaseParser'
import type { ParseInput, ParserExtractedData } from '../types'
import type { RegionText } from '../../retrieval/types'

const logger = getLogger('parsing.pdf')

function hashContent(text: string): string {
  return createHash('sha256').update(text).digest('hex')
}

export class PdfParser extends BaseParser {
  readonly id = 'pdf'

  supports(input: ParseInput): boolean {
    return input.document.fileType === 'pdf'
  }

  protected async extract(input: ParseInput): Promise<ParserExtractedData> {
    const sourcePath = getDocumentFilePath(input.document)
    logger.info({ documentId: input.document.id, sourcePath }, 'pdf text extraction started')

    const pdfjsLib = await import('pdfjs-dist/legacy/build/pdf.mjs')
    const data = new Uint8Array(fs.readFileSync(sourcePath))
    const standardFontsDir = path.join(process.cwd(), 'node_modules/pdfjs-dist/standard_fonts')
    const standardFontDataUrl = fs.existsSync(standardFontsDir)
      ? `${pathToFileURL(standardFontsDir).href}/`
      : undefined

    const loadingTask = pdfjsLib.getDocument({
      data,
      useSystemFonts: true,
      ...(standardFontDataUrl ? { standardFontDataUrl } : {}),
    })

    const pdfDoc = await loadingTask.promise
    logger.info({ documentId: input.document.id, pageCount: pdfDoc.numPages }, 'pdf opened')

    const regions: RegionText[] = []

    for (let pageNumber = 1; pageNumber <= pdfDoc.numPages; pageNumber += 1) {
      const page = await pdfDoc.getPage(pageNumber)
      const textContent = await page.getTextContent()
      const text = normalizeText(
        textContent.items
          .map((item) => ('str' in item ? String(item.str) : ''))
          .join(' '),
      )
      if (!text) continue

      regions.push({
        regionType: 'page',
        regionKey: `page:${pageNumber}`,
        regionHash: hashContent(text),
        text,
        regionStartOffset: 0,
        page: pageNumber,
        sectionTitle: `Page ${pageNumber}`,
      })
    }

    await pdfDoc.destroy()

    logger.info({
      documentId: input.document.id,
      extractedPageCount: regions.length,
      normalizedChars: regions.reduce((sum, region) => sum + region.text.length, 0),
    }, 'pdf text extraction completed')

    const indexedText = regions.map((region) => `[${region.regionKey}]\n${region.text}`).join('\n\n')
    return {
      rawText: indexedText,
      textForIndex: indexedText,
      regions,
    }
  }
}
