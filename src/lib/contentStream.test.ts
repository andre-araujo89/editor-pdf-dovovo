import { PDFDocument, PDFName, PDFRawStream, decodePDFRawStream, StandardFonts, PDFArray } from '@cantoo/pdf-lib'
import { describe, expect, it } from 'vitest'
import { parseOps, removeTextInRects } from './contentStream'
import { buildPdf, pagesFromSource, type SourceFile } from './document'
import type { Annotation } from './annotations'

/** Textos mostrados na página (decodificados como Latin-1), na ordem do conteúdo. */
function shownText(doc: PDFDocument, pageIndex = 0): string[] {
  const page = doc.getPage(pageIndex)
  const c = page.node.Contents()!
  const refs = c instanceof PDFArray ? c.asArray() : [c]
  const out: string[] = []
  for (const r of refs) {
    const s = doc.context.lookup(r) as PDFRawStream
    const bytes = decodePDFRawStream(s).decode()
    for (const op of parseOps(bytes)) {
      if (['Tj', "'", '"', 'TJ'].includes(op.op)) {
        const parts = op.op === 'TJ' && op.args[0]?.t === 'arr' ? op.args[0].v : op.args
        out.push(
          parts
            .filter((p) => p.t === 'str')
            .map((p) => String.fromCharCode(...(p as { v: Uint8Array }).v))
            .join(''),
        )
      }
    }
  }
  return out
}

/** Página escrita "à mão", com fonte que tem /Widths e texto seguido na mesma linha. */
async function handMade(): Promise<PDFDocument> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([400, 400])
  const font = doc.context.obj({
    Type: 'Font',
    Subtype: 'Type1',
    BaseFont: 'Helvetica',
    FirstChar: 32,
    LastChar: 126,
    Widths: Array.from({ length: 95 }, () => 500),
  })
  page.node.setFontDictionary(PDFName.of('F1'), doc.context.register(font))
  const content = [
    'BT /F1 10 Tf 50 300 Td (Nome: ) Tj (Fulano) Tj ET',
    "BT /F1 10 Tf 50 280 Td [(Linha) -250 (dois)] TJ 12 TL (Linha tres) ' ET",
    'BT /F1 10 Tf 50 200 Td (Fica) Tj ET',
  ].join('\n')
  page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(content)))
  return doc
}

describe('removeTextInRects', () => {
  it('apaga só o texto dentro da área e mantém o que vem depois no lugar', async () => {
    const doc = await handMade()
    // "Nome: " vai de x=50 a 80; "Fulano" começa em 80.
    const res = removeTextInRects(doc, doc.getPage(0), [{ x0: 45, y0: 295, x1: 79, y1: 310 }])
    expect(res).toEqual({ found: 1, removed: 1 })
    expect(shownText(doc)).toEqual(['Fulano', 'Linhadois', 'Linha tres', 'Fica'])
    // "Fulano" continua começando em x=80, pois a largura de "Nome: " é conhecida.
  })

  it("apaga TJ e ' por linhas", async () => {
    const doc = await handMade()
    const res = removeTextInRects(doc, doc.getPage(0), [{ x0: 45, y0: 260, x1: 300, y1: 290 }])
    expect(res.removed).toBe(2)
    expect(shownText(doc)).toEqual(['Nome: ', 'Fulano', 'Fica'])
  })

  it('não apaga quando o texto seguinte dependeria de uma largura desconhecida', async () => {
    const doc = await PDFDocument.create()
    const page = doc.addPage([400, 400])
    page.node.setFontDictionary(
      PDFName.of('F1'),
      doc.context.register(doc.context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Desconhecida' })),
    )
    page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream('BT /F1 10 Tf 50 300 Td (A) Tj (B) Tj ET')))
    const res = removeTextInRects(doc, page, [{ x0: 45, y0: 295, x1: 52, y1: 310 }])
    expect(res).toEqual({ found: 1, removed: 0 })
  })
})

describe('edição de texto no PDF salvo', () => {
  it('troca o texto original pelo novo, sem deixar o antigo no arquivo', async () => {
    const orig = await PDFDocument.create()
    const page = orig.addPage([600, 800])
    const helv = await orig.embedFont(StandardFonts.Helvetica)
    page.drawText('Valor: R$ 1.000,00', { x: 50, y: 700, size: 12, font: helv })
    page.drawText('Outra linha', { x: 50, y: 600, size: 12, font: helv })
    const src: SourceFile = { id: 's', name: 'a.pdf', bytes: await orig.save(), pageCount: 1 }
    const pages = pagesFromSource(src)
    const ann: Annotation = {
      id: 'e',
      pageId: pages[0].id,
      type: 'textedit',
      color: '#000000',
      coverColor: '#ffffff',
      cover: [
        [49, 695],
        [200, 712],
      ],
      at: [50, 700],
      width: 150,
      wrap: false,
      size: 12,
      lineHeight: 14,
      font: { family: 'sans', bold: false, italic: false },
      text: 'Valor: R$ 2.500,00',
      lines: ['Valor: R$ 2.500,00'],
    }
    const out = await PDFDocument.load(await buildPdf(pages, new Map([['s', src]]), [ann]))
    const texts = shownText(out)
    expect(texts).toContain('Valor: R$ 2.500,00')
    expect(texts).toContain('Outra linha')
    expect(texts).not.toContain('Valor: R$ 1.000,00')
  })
})
