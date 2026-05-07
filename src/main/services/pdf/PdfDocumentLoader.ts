import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'

function getStandardFontDataUrl(): string | undefined {
  const standardFontsDir = path.join(process.cwd(), 'node_modules/pdfjs-dist/standard_fonts')
  return fs.existsSync(standardFontsDir)
    ? `${pathToFileURL(standardFontsDir).href}/`
    : undefined
}

export async function loadPdfDocumentFromFile(pdfPath: string): Promise<PDFDocumentProxy> {
  const pdfjsLib = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const data = new Uint8Array(fs.readFileSync(pdfPath))
  const standardFontDataUrl = getStandardFontDataUrl()
  const loadingTask = pdfjsLib.getDocument({
    data,
    useSystemFonts: true,
    ...(standardFontDataUrl ? { standardFontDataUrl } : {}),
  })

  return loadingTask.promise
}
