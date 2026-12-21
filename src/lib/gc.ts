/**
 * O pdf-lib grava todos os objetos que conhece, até os que nada mais usa. Depois de
 * apagar texto (tarja, edição) o conteúdo antigo continuaria escondido no arquivo:
 * aqui ele sai de vez.
 */
import { PDFArray, PDFDict, PDFRef, PDFStream, type PDFDocument, type PDFObject } from '@cantoo/pdf-lib'

export function dropUnreachable(doc: PDFDocument): number {
  const { context } = doc
  const seen = new Set<string>()
  const queue: PDFObject[] = []
  const t = context.trailerInfo
  for (const o of [t.Root, t.Info, t.ID]) if (o) queue.push(o as PDFObject)
  while (queue.length) {
    const o = queue.pop()!
    if (o instanceof PDFRef) {
      const key = o.tag
      if (seen.has(key)) continue
      seen.add(key)
      const target = context.lookup(o)
      if (target) queue.push(target)
    } else if (o instanceof PDFDict) {
      for (const [, v] of o.entries()) queue.push(v)
    } else if (o instanceof PDFStream) {
      for (const [, v] of o.dict.entries()) queue.push(v)
    } else if (o instanceof PDFArray) {
      for (let i = 0; i < o.size(); i++) queue.push(o.get(i))
    }
  }
  let dropped = 0
  for (const [ref] of context.enumerateIndirectObjects()) {
    if (!seen.has(ref.tag)) {
      context.delete(ref)
      dropped++
    }
  }
  return dropped
}
