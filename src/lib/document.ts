import { degrees, PDFDocument } from 'pdf-lib'
import { drawAnnotations, type Annotation } from './annotations'

/** Um arquivo PDF aberto no editor. */
export interface SourceFile {
  id: string
  name: string
  bytes: Uint8Array
  pageCount: number
}

/** Uma página do documento em edição, apontando para uma página de um arquivo de origem. */
export interface PageItem {
  id: string
  sourceId: string
  /** Índice da página no arquivo de origem (começa em 0). */
  sourceIndex: number
  /** Rotação extra aplicada pelo usuário, em graus (múltiplo de 90). */
  rotation: number
}

let counter = 0
export function newId(prefix: string): string {
  counter += 1
  return `${prefix}-${Date.now().toString(36)}-${counter}`
}

export function normalizeRotation(deg: number): number {
  return ((deg % 360) + 360) % 360
}

/** Cria as páginas de um arquivo recém-aberto, na ordem original. */
export function pagesFromSource(source: SourceFile): PageItem[] {
  return Array.from({ length: source.pageCount }, (_, i) => ({
    id: newId('pg'),
    sourceId: source.id,
    sourceIndex: i,
    rotation: 0,
  }))
}

export function rotatePages(pages: PageItem[], ids: ReadonlySet<string>, delta: number): PageItem[] {
  return pages.map((p) => (ids.has(p.id) ? { ...p, rotation: normalizeRotation(p.rotation + delta) } : p))
}

export function deletePages(pages: PageItem[], ids: ReadonlySet<string>): PageItem[] {
  return pages.filter((p) => !ids.has(p.id))
}

/** Move a página `from` para a posição `to` (índices na lista atual). */
export function movePage(pages: PageItem[], from: number, to: number): PageItem[] {
  if (from === to || from < 0 || from >= pages.length) return pages
  const next = pages.slice()
  const [moved] = next.splice(from, 1)
  next.splice(Math.max(0, Math.min(to, next.length)), 0, moved)
  return next
}

/**
 * Interpreta um intervalo como "1-3, 5, 8-" (páginas começando em 1)
 * e devolve índices começando em 0, sem repetição e na ordem dada.
 */
export function parsePageRange(input: string, pageCount: number): number[] {
  const result: number[] = []
  const seen = new Set<number>()
  for (const raw of input.split(',')) {
    const part = raw.trim()
    if (!part) continue
    const m = /^(\d*)\s*-\s*(\d*)$/.exec(part)
    let start: number
    let end: number
    if (m) {
      start = m[1] ? Number(m[1]) : 1
      end = m[2] ? Number(m[2]) : pageCount
    } else if (/^\d+$/.test(part)) {
      start = end = Number(part)
    } else {
      throw new Error(`Intervalo inválido: "${part}"`)
    }
    if (start < 1 || end > pageCount || start > end) {
      throw new Error(`Intervalo fora das páginas (1-${pageCount}): "${part}"`)
    }
    for (let i = start; i <= end; i++) {
      if (!seen.has(i - 1)) {
        seen.add(i - 1)
        result.push(i - 1)
      }
    }
  }
  return result
}

/** Monta um novo PDF com as páginas na ordem e rotação atuais. */
export async function buildPdf(
  pages: PageItem[],
  sources: ReadonlyMap<string, SourceFile>,
  annotations: readonly Annotation[] = [],
): Promise<Uint8Array> {
  const out = await PDFDocument.create()
  const loaded = new Map<string, PDFDocument>()
  for (const page of pages) {
    let src = loaded.get(page.sourceId)
    if (!src) {
      const file = sources.get(page.sourceId)
      if (!file) throw new Error('Arquivo de origem não encontrado')
      src = await PDFDocument.load(file.bytes, { ignoreEncryption: true })
      loaded.set(page.sourceId, src)
    }
    const [copied] = await out.copyPages(src, [page.sourceIndex])
    const base = copied.getRotation().angle
    copied.setRotation(degrees(normalizeRotation(base + page.rotation)))
    out.addPage(copied)
    const anns = annotations.filter((a) => a.pageId === page.id)
    if (anns.length) await drawAnnotations(out, copied, anns)
  }
  return out.save()
}
