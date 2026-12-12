import { PDFDocument } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import {
  buildPdf,
  deletePages,
  movePage,
  pagesFromSource,
  parsePageRange,
  rotatePages,
  type SourceFile,
} from './document'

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
    const bytes = await buildPdf(pages, new Map([[a.id, a], [b.id, b]]))
    const out = await PDFDocument.load(bytes)
    expect(out.getPageCount()).toBe(3)
    expect(out.getPages().map((p) => p.getWidth())).toEqual([300, 100, 200])
    expect(out.getPage(0).getRotation().angle).toBe(90)
    expect(out.getPage(1).getRotation().angle).toBe(0)
  })
})
