/**
 * Marcadores (o índice lateral do PDF): leitura com o PDF.js e gravação com o pdf-lib.
 */
import { PDFHexString, PDFName, type PDFDict, type PDFDocument, type PDFPage, type PDFRef } from '@cantoo/pdf-lib'
import type { PdfDoc } from './pdfjs'

export interface Bookmark {
  id: string
  title: string
  /** Página do documento em edição (PageItem.id). */
  pageId: string
  /** Nível no índice: 0 = principal, 1 = dentro do anterior, e assim por diante. */
  level: number
}

/** Marcadores de um PDF aberto, em ordem, com o índice da página (a partir de 0). */
export async function readOutline(doc: PdfDoc): Promise<{ title: string; pageIndex: number; level: number }[]> {
  const out: { title: string; pageIndex: number; level: number }[] = []
  const tree = await doc.getOutline().catch(() => null)
  if (!tree) return out
  const walk = async (items: typeof tree, level: number) => {
    for (const item of items) {
      let pageIndex = -1
      try {
        const dest = typeof item.dest === 'string' ? await doc.getDestination(item.dest) : item.dest
        const ref = dest?.[0]
        if (typeof ref === 'number') pageIndex = ref
        else if (ref && typeof ref === 'object') pageIndex = await doc.getPageIndex(ref as Parameters<PdfDoc['getPageIndex']>[0])
      } catch {
        pageIndex = -1
      }
      if (pageIndex >= 0) out.push({ title: item.title || '(sem título)', pageIndex, level })
      if (item.items?.length) await walk(item.items, pageIndex >= 0 ? level + 1 : level)
    }
  }
  await walk(tree, 0)
  return out
}

/** Grava os marcadores no PDF, no lugar dos que ele tinha. Sem marcadores, o índice sai. */
export function writeOutline(doc: PDFDocument, items: { title: string; page: PDFPage; level: number }[]): void {
  const catalog = doc.catalog
  catalog.delete(PDFName.of('Outlines'))
  if (!items.length) return
  const ctx = doc.context
  const rootRef = ctx.nextRef()
  interface Node {
    ref: PDFRef
    dict: PDFDict
    children: Node[]
  }
  const root: Node = { ref: rootRef, dict: ctx.obj({ Type: 'Outlines' }), children: [] }
  const stack: Node[] = [root]
  for (const it of items) {
    const level = Math.max(0, Math.min(it.level, stack.length - 1))
    stack.length = level + 1
    const node: Node = {
      ref: ctx.nextRef(),
      dict: ctx.obj({ Title: PDFHexString.fromText(it.title), Dest: [it.page.ref, PDFName.of('Fit')] }),
      children: [],
    }
    stack[level].children.push(node)
    stack.push(node)
  }
  const link = (parent: Node): number => {
    let count = 0
    parent.children.forEach((c, i) => {
      c.dict.set(PDFName.of('Parent'), parent.ref)
      if (i > 0) c.dict.set(PDFName.of('Prev'), parent.children[i - 1].ref)
      if (i < parent.children.length - 1) c.dict.set(PDFName.of('Next'), parent.children[i + 1].ref)
      count += 1 + link(c)
    })
    if (parent.children.length) {
      parent.dict.set(PDFName.of('First'), parent.children[0].ref)
      parent.dict.set(PDFName.of('Last'), parent.children[parent.children.length - 1].ref)
      parent.dict.set(PDFName.of('Count'), ctx.obj(parent === root ? count : parent.children.length))
    }
    ctx.assign(parent.ref, parent.dict)
    return count
  }
  link(root)
  catalog.set(PDFName.of('Outlines'), rootRef)
}
