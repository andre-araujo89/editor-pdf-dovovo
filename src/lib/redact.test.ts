import { decodePDFRawStream, PDFDocument, PDFRawStream, StandardFonts } from '@cantoo/pdf-lib'
import { describe, expect, it } from 'vitest'
import { parseOps } from './contentStream'
import { buildPdf, pagesFromSource, type SourceFile } from './document'
import type { Annotation } from './annotations'

/** Todo o texto de todos os fluxos do arquivo, inclusive os que nada usa. */
function everyShownText(doc: PDFDocument): string {
  let all = ''
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue
    let bytes: Uint8Array
    try {
      bytes = decodePDFRawStream(obj).decode()
    } catch {
      continue
    }
    for (const op of parseOps(bytes)) {
      const parts = op.op === 'TJ' && op.args[0]?.t === 'arr' ? op.args[0].v : op.args
      for (const p of parts) if (p.t === 'str') all += String.fromCharCode(...p.v)
      if (op.op === 'TJ') all += '|'
    }
  }
  return all
}

describe('tarja', () => {
  it('apaga só as letras sob a tarja e o resto da linha fica', async () => {
    const doc = await PDFDocument.create()
    const font = await doc.embedFont(StandardFonts.Helvetica)
    const page = doc.addPage([400, 400])
    page.drawText('Nome: Ana CPF 123.456 fim', { x: 50, y: 300, size: 12, font })
    const bytes = await doc.save()
    expect(everyShownText(await PDFDocument.load(bytes))).toContain('123.456')

    const src: SourceFile = { id: 's', name: 'a.pdf', bytes, pageCount: 1 }
    const pages = pagesFromSource(src)
    const x0 = 50 + font.widthOfTextAtSize('Nome: Ana CPF ', 12)
    const x1 = 50 + font.widthOfTextAtSize('Nome: Ana CPF 123.456', 12)
    const redact: Annotation = {
      id: 'r',
      pageId: pages[0].id,
      type: 'redact',
      color: '#000000',
      a: [x0 + 1, 295],
      b: [x1 - 1, 312],
      width: 0,
    }
    const out = await PDFDocument.load(await buildPdf(pages, new Map([['s', src]]), [redact]))
    const text = everyShownText(out)
    expect(text).not.toContain('123')
    expect(text).not.toContain('456')
    expect(text).toContain('Nome: Ana CPF ')
    expect(text).toContain(' fim')
  })

  it('também vale ao juntar arquivos (cópia de páginas)', async () => {
    const doc = await PDFDocument.create()
    const font = await doc.embedFont(StandardFonts.TimesRoman)
    doc.addPage([400, 400]).drawText('Segredo', { x: 50, y: 300, size: 20, font })
    doc.addPage([400, 400]).drawText('Livre', { x: 50, y: 300, size: 20, font })
    const bytes = await doc.save()
    const src: SourceFile = { id: 's', name: 'a.pdf', bytes, pageCount: 2 }
    const pages = pagesFromSource(src).reverse()
    const redact: Annotation = { id: 'r', pageId: pages[1].id, type: 'redact', color: '#000000', a: [40, 290], b: [200, 330], width: 0 }
    const out = await PDFDocument.load(await buildPdf(pages, new Map([['s', src]]), [redact]))
    const text = everyShownText(out)
    expect(text).not.toContain('Segredo')
    expect(text).toContain('Livre')
  })
})
