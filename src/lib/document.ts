import { degrees, PDFDocument, type PDFPage } from '@cantoo/pdf-lib'
import { addLinks, drawAnnotations, type Annotation } from './annotations'
import { dropUnreachable } from './gc'
import { drawDecor, hasDecor, type Decor } from './decor'
import { writeOutline, type Bookmark } from './outline'
import { applyFormValues, type FormValues } from './forms'

/** Um arquivo PDF aberto no editor. */
export interface SourceFile {
  id: string
  name: string
  bytes: Uint8Array
  pageCount: number
  /** Senha com que o arquivo foi aberto, se tinha. Os bytes guardados já estão sem criptografia. */
  password?: string
}

/** Uma página do documento em edição, apontando para uma página de um arquivo de origem. */
export interface PageItem {
  id: string
  sourceId: string
  /** Índice da página no arquivo de origem (começa em 0). */
  sourceIndex: number
  /** Rotação extra aplicada pelo usuário, em graus (múltiplo de 90). */
  rotation: number
  /** Recorte da página: [x0, y0, x1, y1] no espaço do PDF. */
  crop?: [number, number, number, number]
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

/** Valores de formulário editados, por arquivo de origem. */
export type FormEdits = ReadonlyMap<string, FormValues>

/** As páginas são exatamente as do arquivo, na ordem original? */
function isWholeSource(pages: PageItem[], source: SourceFile | undefined): boolean {
  return !!source && pages.length === source.pageCount && pages.every((p, i) => p.sourceId === source.id && p.sourceIndex === i)
}

/**
 * Monta um novo PDF com as páginas na ordem e rotação atuais.
 *
 * Quando o resultado é o próprio arquivo aberto (mesmas páginas, mesma ordem), ele é
 * editado no lugar e os formulários continuam preenchíveis. Ao juntar ou reorganizar
 * arquivos, os formulários preenchidos são achatados (viram texto fixo), porque os
 * campos não sobrevivem à cópia de páginas entre documentos.
 */
export async function buildPdf(
  pages: PageItem[],
  sources: ReadonlyMap<string, SourceFile>,
  annotations: readonly Annotation[] = [],
  formEdits: FormEdits = new Map(),
  decor: Decor | null = null,
  bookmarks?: readonly Bookmark[],
): Promise<Uint8Array> {
  // Páginas com tarja sobre imagens: viram imagem no fim, para nada ficar por baixo.
  const raster: number[] = []
  const decorFonts = new Map()
  const outPages = new Map<string, PDFPage>()
  const first = pages[0] && sources.get(pages[0].sourceId)
  if (first && isWholeSource(pages, first)) {
    const doc = await PDFDocument.load(first.bytes, { ignoreEncryption: true })
    const edits = formEdits.get(first.id)
    if (edits) applyFormValues(doc, edits)
    const docPages = doc.getPages()
    for (let i = 0; i < pages.length; i++) {
      const page = docPages[i]
      page.setRotation(degrees(normalizeRotation(page.getRotation().angle + pages[i].rotation)))
      applyCrop(page, pages[i].crop)
      const anns = annotations.filter((a) => a.pageId === pages[i].id)
      if (anns.length && (await drawAnnotations(doc, page, anns)).rasterRects.length) raster.push(i)
      if (hasDecor(decor)) await drawDecor(doc, page, decor, i, pages.length, decorFonts)
      outPages.set(pages[i].id, page)
    }
    addLinks(doc, annotations, outPages)
    if (bookmarks) writeOutline(doc, outlineItems(bookmarks, outPages))
    dropUnreachable(doc)
    return finish(await doc.save(), raster)
  }

  const out = await PDFDocument.create()
  const loaded = new Map<string, PDFDocument>()
  for (const page of pages) {
    let src = loaded.get(page.sourceId)
    if (!src) {
      const file = sources.get(page.sourceId)
      if (!file) throw new Error('Arquivo de origem não encontrado')
      src = await PDFDocument.load(file.bytes, { ignoreEncryption: true })
      const edits = formEdits.get(page.sourceId)
      if (edits && Object.keys(edits).length) {
        applyFormValues(src, edits)
        try {
          src.getForm().flatten()
        } catch {
          // Alguns formulários não podem ser achatados; seguem como estão.
        }
      }
      loaded.set(page.sourceId, src)
    }
    const [copied] = await out.copyPages(src, [page.sourceIndex])
    const base = copied.getRotation().angle
    copied.setRotation(degrees(normalizeRotation(base + page.rotation)))
    applyCrop(copied, page.crop)
    out.addPage(copied)
    const anns = annotations.filter((a) => a.pageId === page.id)
    if (anns.length && (await drawAnnotations(out, copied, anns)).rasterRects.length) raster.push(out.getPageCount() - 1)
    if (hasDecor(decor)) await drawDecor(out, copied, decor, out.getPageCount() - 1, pages.length, decorFonts)
    outPages.set(page.id, copied)
  }
  addLinks(out, annotations, outPages)
  if (bookmarks) writeOutline(out, outlineItems(bookmarks, outPages))
  dropUnreachable(out)
  return finish(await out.save(), raster)
}

async function finish(bytes: Uint8Array, raster: number[]): Promise<Uint8Array> {
  if (!raster.length) return bytes
  const { rasterizePages } = await import('./rasterize')
  return rasterizePages(bytes, raster)
}

function outlineItems(bookmarks: readonly Bookmark[], pages: Map<string, PDFPage>) {
  return bookmarks.flatMap((b) => {
    const page = pages.get(b.pageId)
    return page ? [{ title: b.title, page, level: b.level }] : []
  })
}

/** Recorte: a área visível (CropBox) passa a ser só a escolhida, dentro da página. */
function applyCrop(page: PDFPage, crop: PageItem['crop']): void {
  if (!crop) return
  const box = page.getCropBox()
  const x0 = Math.max(crop[0], box.x)
  const y0 = Math.max(crop[1], box.y)
  const x1 = Math.min(crop[2], box.x + box.width)
  const y1 = Math.min(crop[3], box.y + box.height)
  if (x1 - x0 < 1 || y1 - y0 < 1) return
  page.setCropBox(x0, y0, x1 - x0, y1 - y0)
}
