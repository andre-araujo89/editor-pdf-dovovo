import * as pdfjs from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { TextBox } from './textSnap'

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

/** Trechos de texto horizontais de uma página, para encaixar destaques no texto. */
export async function pageTextBoxes(doc: PdfDoc, index: number): Promise<TextBox[]> {
  const page = await doc.getPage(index + 1)
  const content = await page.getTextContent()
  const boxes: TextBox[] = []
  for (const it of content.items) {
    if (!('str' in it) || !it.str.trim()) continue
    const [a, b, c, d, e, f] = it.transform as number[]
    if (Math.abs(b) > 0.01 || Math.abs(c) > 0.01 || a <= 0) continue
    boxes.push({
      x: e,
      y: f,
      width: it.width,
      height: it.height || Math.abs(d),
      chars: it.str.length,
    })
  }
  return boxes
}
