import { PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber } from '@cantoo/pdf-lib'
import { describe, expect, it } from 'vitest'
import { buildPdf, pagesFromSource, type SourceFile } from './document'

function titles(doc: PDFDocument): string[] {
  const out: string[] = []
  const root = doc.catalog.lookupMaybe(PDFName.of('Outlines'), PDFDict)
  const walk = (node: PDFDict | undefined, depth: number) => {
    for (let n = node; n; n = n.lookupMaybe(PDFName.of('Next'), PDFDict)) {
      out.push('  '.repeat(depth) + (n.lookup(PDFName.of('Title')) as PDFHexString).decodeText())
      walk(n.lookupMaybe(PDFName.of('First'), PDFDict), depth + 1)
    }
  }
  walk(root?.lookupMaybe(PDFName.of('First'), PDFDict), 0)
  return out
}

describe('marcadores', () => {
  it('grava os marcadores com níveis e segue a ordem das páginas', async () => {
    const doc = await PDFDocument.create()
    for (let i = 0; i < 3; i++) doc.addPage([200, 200])
    const src: SourceFile = { id: 's', name: 'a.pdf', bytes: await doc.save(), pageCount: 3 }
    const pages = pagesFromSource(src)
    const bookmarks = [
      { id: '1', title: 'Contrato', pageId: pages[0].id, level: 0 },
      { id: '2', title: 'Cláusula 1ª', pageId: pages[1].id, level: 1 },
      { id: '3', title: 'Cláusula 2ª', pageId: pages[2].id, level: 1 },
      { id: '4', title: 'Anexos', pageId: pages[2].id, level: 0 },
    ]
    const out = await PDFDocument.load(await buildPdf(pages, new Map([['s', src]]), [], new Map(), null, bookmarks))
    expect(titles(out)).toEqual(['Contrato', '  Cláusula 1ª', '  Cláusula 2ª', 'Anexos'])
    const root = out.catalog.lookup(PDFName.of('Outlines'), PDFDict)
    expect((root.lookup(PDFName.of('Count')) as PDFNumber).asNumber()).toBe(4)

    // Página excluída: o marcador dela não é gravado.
    const out2 = await PDFDocument.load(await buildPdf([pages[0], pages[2]], new Map([['s', src]]), [], new Map(), null, bookmarks))
    expect(titles(out2)).toEqual(['Contrato', '  Cláusula 2ª', 'Anexos'])
  })
})
