import { PDFDict, PDFDocument, PDFHexString, PDFName } from '@cantoo/pdf-lib'
import { describe, expect, it } from 'vitest'
import { buildPdf, deletePages, movePage, pagesFromSource, parsePageRange, rotatePages, type SourceFile } from './document'
import { imagePlacement, type Annotation } from './annotations'

async function makePdf(widths: number[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  for (const w of widths) doc.addPage([w, 800])
  return doc.save()
}

async function source(id: string, widths: number[]): Promise<SourceFile> {
  return { id, name: `${id}.pdf`, bytes: await makePdf(widths), pageCount: widths.length }
}

describe('parsePageRange', () => {
  it('aceita páginas soltas e intervalos', () => {
    expect(parsePageRange('1-3, 5, 8-', 9)).toEqual([0, 1, 2, 4, 7, 8])
  })
  it('remove repetições', () => {
    expect(parsePageRange('2,1-3', 5)).toEqual([1, 0, 2])
  })
  it('recusa páginas fora do documento', () => {
    expect(() => parsePageRange('4', 3)).toThrow()
    expect(() => parsePageRange('abc', 3)).toThrow()
  })
})

describe('operações de página', () => {
  it('gira, move e exclui', async () => {
    const src = await source('a', [100, 200, 300])
    let pages = pagesFromSource(src)
    pages = rotatePages(pages, new Set([pages[0].id]), -90)
    expect(pages[0].rotation).toBe(270)
    pages = movePage(pages, 0, 2)
    expect(pages.map((p) => p.sourceIndex)).toEqual([1, 2, 0])
    pages = deletePages(pages, new Set([pages[1].id]))
    expect(pages.map((p) => p.sourceIndex)).toEqual([1, 0])
  })
})

describe('buildPdf', () => {
  it('mescla arquivos respeitando ordem e rotação', async () => {
    const a = await source('a', [100, 200])
    const b = await source('b', [300])
    const pa = pagesFromSource(a)
    const pb = pagesFromSource(b)
    let pages = [...pa, ...pb]
    pages = movePage(pages, 2, 0)
    pages = rotatePages(pages, new Set([pages[0].id]), 90)
    const bytes = await buildPdf(
      pages,
      new Map([
        [a.id, a],
        [b.id, b],
      ]),
    )
    const out = await PDFDocument.load(bytes)
    expect(out.getPageCount()).toBe(3)
    expect(out.getPages().map((p) => p.getWidth())).toEqual([300, 100, 200])
    expect(out.getPage(0).getRotation().angle).toBe(90)
    expect(out.getPage(1).getRotation().angle).toBe(0)
  })
})

describe('buildPdf com marcações', () => {
  it('aplica desenhos no conteúdo e cria notas como comentários', async () => {
    const a = await source('a', [600, 600])
    const pages = pagesFromSource(a)
    const anns: Annotation[] = [
      {
        id: '1',
        pageId: pages[0].id,
        type: 'highlight',
        color: '#ffeb3b',
        a: [10, 10],
        b: [100, 40],
        width: 2,
      },
      {
        id: '2',
        pageId: pages[0].id,
        type: 'ink',
        color: '#e53935',
        points: [
          [0, 0],
          [50, 50],
          [80, 20],
        ],
        width: 2,
      },
      {
        id: '3',
        pageId: pages[0].id,
        type: 'arrow',
        color: '#000000',
        a: [0, 0],
        b: [100, 100],
        width: 2,
      },
      {
        id: '4',
        pageId: pages[0].id,
        type: 'text',
        color: '#000000',
        at: [50, 500],
        text: 'Atenção: ção ✓\nlinha 2',
        size: 14,
        rot: 0,
      },
      {
        id: '5',
        pageId: pages[1].id,
        type: 'note',
        color: '#ffc107',
        at: [300, 300],
        text: 'Revisar este parágrafo',
      },
      {
        id: '6',
        pageId: 'pagina-excluida',
        type: 'rect',
        color: '#000000',
        a: [0, 0],
        b: [10, 10],
        width: 1,
      },
    ]
    const out = await PDFDocument.load(await buildPdf(pages, new Map([[a.id, a]]), anns))
    const notes = out.getPage(1).node.Annots()
    expect(notes?.size()).toBe(1)
    const note = out.context.lookup(notes!.get(0)) as PDFDict
    expect((note.get(PDFName.of('Contents')) as PDFHexString).decodeText()).toBe('Revisar este parágrafo')
    expect(out.getPage(0).node.Annots()?.size() ?? 0).toBe(0)
    expect(out.getPage(0).node.Contents()).toBeDefined()
  })
})

describe('imagens e caixa branca', () => {
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg=='
  it('grava a imagem e a caixa branca na página', async () => {
    const a = await source('a', [600])
    const pages = pagesFromSource(a)
    const anns: Annotation[] = [
      {
        id: '1',
        pageId: pages[0].id,
        type: 'image',
        color: '#000',
        a: [100, 100],
        b: [300, 200],
        src: PNG,
        rot: 90,
      },
      {
        id: '2',
        pageId: pages[0].id,
        type: 'whiteout',
        color: '#ffffff',
        a: [0, 0],
        b: [50, 50],
        width: 1,
      },
      {
        id: '3',
        pageId: pages[0].id,
        type: 'highlight',
        color: '#ffeb3b',
        a: [0, 0],
        b: [100, 40],
        width: 1,
        lines: [
          [
            [0, 20],
            [100, 40],
          ],
          [
            [0, 0],
            [60, 18],
          ],
        ],
      },
    ]
    const bytes = await buildPdf(pages, new Map([[a.id, a]]), anns)
    const out = await PDFDocument.load(bytes)
    const xobjects = out.getPage(0).node.Resources()?.lookup(PDFName.of('XObject'), PDFDict)
    expect(xobjects?.keys().length).toBe(1)
  })
  it('posiciona imagem girada preenchendo o retângulo', () => {
    const r = { x: 10, y: 20, w: 100, h: 50 }
    expect(imagePlacement(r, 90)).toMatchObject({ x: 110, y: 20, width: 50, height: 100 })
    expect(imagePlacement(r, 270)).toMatchObject({ x: 10, y: 70, width: 50, height: 100 })
    expect(imagePlacement(r, 0)).toMatchObject({ x: 10, y: 20, width: 100, height: 50 })
  })
})
