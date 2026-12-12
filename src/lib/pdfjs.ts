import * as pdfjs from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

export type PdfDoc = pdfjs.PDFDocumentProxy
export type RenderTask = pdfjs.RenderTask
export type PageViewport = pdfjs.PageViewport

/** Abre um PDF para exibição. Usa uma cópia dos bytes, pois o PDF.js os transfere para o worker. */
export async function openForView(bytes: Uint8Array): Promise<PdfDoc> {
  return pdfjs.getDocument({ data: bytes.slice() }).promise
}

/** Texto de uma página, para a busca. */
export async function pageText(doc: PdfDoc, index: number): Promise<string> {
  const page = await doc.getPage(index + 1)
  const content = await page.getTextContent()
  return content.items.map((it) => ('str' in it ? it.str + (it.hasEOL ? '\n' : '') : '')).join('')
}
