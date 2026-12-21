import { redactInRects, removeTextInRects, type Rect } from './contentStream'
import { standardFontFor } from './fonts'
import type { FontStyle } from './textBlocks'
import {
  BlendMode,
  degrees,
  PDFArray,
  PDFDict,
  PDFHexString,
  PDFNumber,
  PDFString,
  PDFName,
  rgb,
  StandardFonts,
  type PDFDocument,
  type PDFFont,
  type PDFPage,
} from '@cantoo/pdf-lib'

/** Ponto no espaço de coordenadas do PDF (pontos, origem no canto inferior esquerdo da página sem rotação). */
export type Pt = [number, number]

export type Tool =
  | 'select'
  | 'highlight'
  | 'underline'
  | 'strike'
  | 'rect'
  | 'ellipse'
  | 'line'
  | 'arrow'
  | 'ink'
  | 'text'
  | 'note'
  | 'whiteout'
  | 'redact'
  | 'stamp'
  | 'link'
  | 'crop'
  | 'image'
  | 'edittext'

interface Base {
  id: string
  /** Página do documento em edição (PageItem.id) a que a marcação pertence. */
  pageId: string
  color: string
}

/** Marcações definidas por dois cantos opostos. */
export interface BoxAnnotation extends Base {
  type: 'highlight' | 'underline' | 'strike' | 'rect' | 'ellipse' | 'whiteout' | 'redact'
  a: Pt
  b: Pt
  width: number
  /** Para marcações de texto: um retângulo por linha selecionada (a e b ficam como contorno geral). */
  lines?: [Pt, Pt][]
}

export interface ImageAnnotation extends Base {
  type: 'image'
  a: Pt
  b: Pt
  /** Imagem em data URL (PNG ou JPEG). */
  src: string
  /** Rotação total da página na tela quando a imagem foi inserida, para ela aparecer em pé. */
  rot: number
}

/** Carimbo: texto em negrito dentro de uma moldura, que ocupa a caixa a-b. */
export interface StampAnnotation extends Base {
  type: 'stamp'
  a: Pt
  b: Pt
  text: string
  /** Rotação da página na tela quando o carimbo foi posto, para ele aparecer em pé. */
  rot: number
}

/** Área clicável: abre um endereço da internet ou vai para uma página do documento. */
export interface LinkAnnotation extends Base {
  type: 'link'
  a: Pt
  b: Pt
  url?: string
  /** Página de destino (PageItem.id). */
  targetPageId?: string
}

export interface LineAnnotation extends Base {
  type: 'line' | 'arrow'
  a: Pt
  b: Pt
  width: number
}

export interface InkAnnotation extends Base {
  type: 'ink'
  points: Pt[]
  width: number
}

export interface TextAnnotation extends Base {
  type: 'text'
  at: Pt
  text: string
  size: number
  /** Rotação total da página na tela quando o texto foi criado, para ele aparecer em pé. */
  rot: number
}

export interface NoteAnnotation extends Base {
  type: 'note'
  at: Pt
  text: string
}

/** Texto original da página substituído: cobre o trecho antigo e escreve o novo no lugar. */
export interface TextEditAnnotation extends Base {
  type: 'textedit'
  /** Área do texto original que fica coberta. */
  cover: [Pt, Pt]
  coverColor: string
  /** Início da linha de base da primeira linha. */
  at: Pt
  /** Largura do parágrafo, para quebrar as linhas. */
  width: number
  /** Se as linhas quebram pela largura (parágrafo) ou só no Enter (linha solta). */
  wrap: boolean
  size: number
  lineHeight: number
  font: FontStyle
  text: string
  /** Linhas já quebradas, iguais na tela e no PDF salvo. */
  lines: string[]
}

export type Annotation =
  | BoxAnnotation
  | LineAnnotation
  | InkAnnotation
  | TextAnnotation
  | NoteAnnotation
  | ImageAnnotation
  | TextEditAnnotation
  | StampAnnotation
  | LinkAnnotation

/** Marcações que podem ser redimensionadas pelo canto. */
export function isResizable(ann: Annotation): ann is BoxAnnotation | ImageAnnotation | StampAnnotation | LinkAnnotation {
  return (
    ['rect', 'ellipse', 'whiteout', 'redact', 'image', 'stamp', 'link'].includes(ann.type) ||
    (ann.type === 'highlight' && !('lines' in ann && ann.lines))
  )
}

export const NOTE_SIZE = 20
export const TEXT_LINE_HEIGHT = 1.2

export function boxOf(a: Pt, b: Pt): { x: number; y: number; w: number; h: number } {
  const x = Math.min(a[0], b[0])
  const y = Math.min(a[1], b[1])
  return { x, y, w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]) }
}

/** Desloca uma marcação (usado ao arrastá-la). */
export function moveAnnotation(ann: Annotation, dx: number, dy: number): Annotation {
  const mv = (p: Pt): Pt => [p[0] + dx, p[1] + dy]
  switch (ann.type) {
    case 'ink':
      return { ...ann, points: ann.points.map(mv) }
    case 'text':
    case 'note':
      return { ...ann, at: mv(ann.at) }
    case 'textedit':
      // O texto editado fica no lugar do original.
      return ann
    case 'line':
    case 'arrow':
    case 'image':
    case 'stamp':
    case 'link':
      return { ...ann, a: mv(ann.a), b: mv(ann.b) }
    default:
      return {
        ...ann,
        a: mv(ann.a),
        b: mv(ann.b),
        lines: ann.lines?.map(([p, q]) => [mv(p), mv(q)] as [Pt, Pt]),
      }
  }
}

export function hexToRgb(hex: string) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex)
  if (!m) return rgb(0, 0, 0)
  return rgb(parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255)
}

/** Ponta da seta: dois segmentos a partir de `b`, voltados para `a`. */
export function arrowHead(a: Pt, b: Pt, size: number): [Pt, Pt] {
  const ang = Math.atan2(b[1] - a[1], b[0] - a[0])
  const spread = Math.PI / 7
  return [
    [b[0] - size * Math.cos(ang - spread), b[1] - size * Math.sin(ang - spread)],
    [b[0] - size * Math.cos(ang + spread), b[1] - size * Math.sin(ang + spread)],
  ]
}

export function dataUrlBytes(url: string): Uint8Array {
  const bin = atob(url.slice(url.indexOf(',') + 1))
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

/**
 * Onde desenhar uma imagem girada em `rot` graus para ela preencher o retângulo `r`.
 * O pdf-lib gira no sentido anti-horário em torno do canto inferior esquerdo.
 */
export function imagePlacement(r: { x: number; y: number; w: number; h: number }, rot: number) {
  switch (((rot % 360) + 360) % 360) {
    case 90:
      return { x: r.x + r.w, y: r.y, width: r.h, height: r.w, rotate: degrees(90) }
    case 180:
      return { x: r.x + r.w, y: r.y + r.h, width: r.w, height: r.h, rotate: degrees(180) }
    case 270:
      return { x: r.x, y: r.y + r.h, width: r.h, height: r.w, rotate: degrees(270) }
    default:
      return { x: r.x, y: r.y, width: r.w, height: r.h, rotate: degrees(0) }
  }
}

/** Troca caracteres que a fonte padrão (WinAnsi) não tem, para não quebrar o salvamento. */
function safeText(font: PDFFont, text: string): string {
  const supported = new Set(font.getCharacterSet())
  return Array.from(text)
    .map((ch) => (ch === '\n' || supported.has(ch.codePointAt(0)!) ? ch : '?'))
    .join('')
}

/**
 * Desenha as marcações na página. Notas viram anotações de comentário do PDF
 * (aparecem como ícone em outros leitores); o resto é aplicado ao conteúdo da página.
 */
export async function drawAnnotations(doc: PDFDocument, page: PDFPage, anns: Annotation[]): Promise<{ rasterRects: Rect[] }> {
  let font: PDFFont | null = null
  const fonts = new Map<StandardFonts, PDFFont>()
  // Tarjas primeiro: apagam letras, comentários e campos que estão por baixo.
  const redactions = anns.filter((a) => a.type === 'redact').map((a) => toRect(boxOf((a as BoxAnnotation).a, (a as BoxAnnotation).b)))
  let rasterRects: Rect[] = []
  if (redactions.length) {
    const res = redactInRects(doc, page, redactions)
    removeAnnotsIn(page, redactions)
    if (res.needsRaster) rasterRects = redactions
  }
  // Primeiro apaga do conteúdo da página o texto original que foi editado
  // (antes de qualquer desenho, que acrescenta conteúdo novo à página).
  const needsCover = new Set<string>()
  for (const ann of anns) {
    if (ann.type !== 'textedit') continue
    const r = boxOf(ann.cover[0], ann.cover[1])
    const res = removeTextInRects(doc, page, [{ x0: r.x, y0: r.y, x1: r.x + r.w, y1: r.y + r.h }])
    // Se algo ficou (texto dentro de objetos, fontes sem larguras), cobre também.
    if (res.found === 0 || res.removed < res.found) needsCover.add(ann.id)
  }
  for (const ann of anns) {
    const color = hexToRgb(ann.color)
    switch (ann.type) {
      case 'highlight': {
        for (const [a, b] of ann.lines ?? [[ann.a, ann.b]]) {
          const r = boxOf(a, b)
          page.drawRectangle({
            x: r.x,
            y: r.y,
            width: r.w,
            height: r.h,
            color,
            opacity: 0.4,
            blendMode: BlendMode.Multiply,
          })
        }
        break
      }
      case 'underline':
      case 'strike': {
        for (const [a, b] of ann.lines ?? [[ann.a, ann.b]]) {
          const r = boxOf(a, b)
          const y = ann.type === 'underline' ? r.y + r.h * 0.12 : r.y + r.h * 0.45
          page.drawLine({
            start: { x: r.x, y },
            end: { x: r.x + r.w, y },
            thickness: ann.width,
            color,
          })
        }
        break
      }
      case 'whiteout':
      case 'redact': {
        const r = boxOf(ann.a, ann.b)
        page.drawRectangle({ x: r.x, y: r.y, width: r.w, height: r.h, color })
        break
      }
      case 'stamp': {
        const bold = fonts.get(StandardFonts.HelveticaBold) ?? (await doc.embedFont(StandardFonts.HelveticaBold))
        fonts.set(StandardFonts.HelveticaBold, bold)
        drawStamp(page, ann, bold)
        break
      }
      case 'link':
        // Os links entram depois, quando todas as páginas já existem (ver addLinks).
        break
      case 'image': {
        const img = ann.src.startsWith('data:image/jpeg')
          ? await doc.embedJpg(dataUrlBytes(ann.src))
          : await doc.embedPng(dataUrlBytes(ann.src))
        page.drawImage(img, imagePlacement(boxOf(ann.a, ann.b), ann.rot))
        break
      }
      case 'rect': {
        const r = boxOf(ann.a, ann.b)
        page.drawRectangle({
          x: r.x,
          y: r.y,
          width: r.w,
          height: r.h,
          borderColor: color,
          borderWidth: ann.width,
        })
        break
      }
      case 'ellipse': {
        const r = boxOf(ann.a, ann.b)
        page.drawEllipse({
          x: r.x + r.w / 2,
          y: r.y + r.h / 2,
          xScale: r.w / 2,
          yScale: r.h / 2,
          borderColor: color,
          borderWidth: ann.width,
        })
        break
      }
      case 'line':
      case 'arrow': {
        page.drawLine({
          start: { x: ann.a[0], y: ann.a[1] },
          end: { x: ann.b[0], y: ann.b[1] },
          thickness: ann.width,
          color,
        })
        if (ann.type === 'arrow') {
          for (const p of arrowHead(ann.a, ann.b, 6 + ann.width * 3)) {
            page.drawLine({
              start: { x: ann.b[0], y: ann.b[1] },
              end: { x: p[0], y: p[1] },
              thickness: ann.width,
              color,
            })
          }
        }
        break
      }
      case 'ink': {
        if (ann.points.length < 2) break
        // drawSvgPath usa y para baixo; invertendo o sinal ficamos no espaço do PDF.
        const path = ann.points.map((p, i) => `${i ? 'L' : 'M'}${p[0]} ${-p[1]}`).join(' ')
        page.drawSvgPath(path, {
          x: 0,
          y: 0,
          borderColor: color,
          borderWidth: ann.width,
          borderLineCap: 1,
        })
        break
      }
      case 'text': {
        font ??= await doc.embedFont(StandardFonts.Helvetica)
        page.drawText(safeText(font, ann.text), {
          x: ann.at[0],
          y: ann.at[1],
          size: ann.size,
          font,
          color,
          lineHeight: ann.size * TEXT_LINE_HEIGHT,
          rotate: degrees(ann.rot),
        })
        break
      }
      case 'textedit': {
        if (needsCover.has(ann.id)) {
          const r = boxOf(ann.cover[0], ann.cover[1])
          page.drawRectangle({ x: r.x, y: r.y, width: r.w, height: r.h, color: hexToRgb(ann.coverColor) })
        }
        const key = standardFontFor(ann.font)
        let f = fonts.get(key)
        if (!f) {
          f = await doc.embedFont(key)
          fonts.set(key, f)
        }
        const ff = f
        ann.lines.forEach((line, i) => {
          page.drawText(safeText(ff, line), { x: ann.at[0], y: ann.at[1] - i * ann.lineHeight, size: ann.size, font: ff, color })
        })
        break
      }
      case 'note': {
        const [x, y] = ann.at
        const dict = doc.context.obj({
          Type: 'Annot',
          Subtype: 'Text',
          Rect: [x, y - NOTE_SIZE, x + NOTE_SIZE, y],
          Contents: PDFHexString.fromText(ann.text),
          Name: 'Comment',
          C: [color.red, color.green, color.blue],
          F: 4,
          Open: false,
        })
        dict.set(PDFName.of('M'), PDFHexString.fromText(new Date().toISOString()))
        page.node.addAnnot(doc.context.register(dict))
        break
      }
    }
  }
  return { rasterRects }
}

function toRect(r: { x: number; y: number; w: number; h: number }): Rect {
  return { x0: r.x, y0: r.y, x1: r.x + r.w, y1: r.y + r.h }
}

/** Tira da página os comentários, links e campos que encostam nas áreas da tarja. */
function removeAnnotsIn(page: PDFPage, rects: Rect[]): void {
  const annots = page.node.Annots()
  if (!annots) return
  for (let i = annots.size() - 1; i >= 0; i--) {
    const dict = annots.lookupMaybe(i, PDFDict)
    const r = dict?.lookupMaybe(PDFName.of('Rect'), PDFArray)
    if (!r) continue
    const [x0, y0, x1, y1] = [0, 1, 2, 3].map((k) => (r.lookup(k) as PDFNumber | undefined)?.asNumber() ?? 0)
    const box = { x0: Math.min(x0, x1), y0: Math.min(y0, y1), x1: Math.max(x0, x1), y1: Math.max(y0, y1) }
    if (!rects.some((q) => box.x0 < q.x1 && box.x1 > q.x0 && box.y0 < q.y1 && box.y1 > q.y0)) continue
    // Campo de formulário: o valor também fica no campo, não só no desenho.
    for (let d: PDFDict | undefined = dict; d; d = d.lookupMaybe(PDFName.of('Parent'), PDFDict)) {
      d.delete(PDFName.of('V'))
      d.delete(PDFName.of('AP'))
    }
    annots.remove(i)
  }
}

/** Medidas do carimbo na caixa: tamanho da letra e espessura da moldura. */
export function stampLayout(boxW: number, boxH: number, widthAt1: number): { size: number; border: number } {
  const border = Math.max(1.5, Math.min(boxW, boxH) * 0.06)
  const size = Math.max(4, Math.min((boxH - border * 4) * 0.62, (boxW - border * 6) / Math.max(widthAt1, 0.01)))
  return { size, border }
}

function drawStamp(page: PDFPage, ann: StampAnnotation, font: PDFFont): void {
  const r = boxOf(ann.a, ann.b)
  const color = hexToRgb(ann.color)
  const upright = ann.rot % 180 !== 0
  const w = upright ? r.h : r.w
  const h = upright ? r.w : r.h
  const text = safeText(font, ann.text)
  const { size, border } = stampLayout(w, h, font.widthOfTextAtSize(text, 1))
  page.drawRectangle({
    x: r.x + border / 2,
    y: r.y + border / 2,
    width: r.w - border,
    height: r.h - border,
    borderColor: color,
    borderWidth: border,
    opacity: 0,
    borderOpacity: 0.85,
  })
  const tw = font.widthOfTextAtSize(text, size)
  const th = size * 0.7
  // Texto centrado na caixa, em pé na orientação em que a página estava na tela.
  const ang = (ann.rot * Math.PI) / 180
  const cx = r.x + r.w / 2
  const cy = r.y + r.h / 2
  const x = cx - (Math.cos(ang) * tw) / 2 + (Math.sin(ang) * th) / 2
  const y = cy - (Math.sin(ang) * tw) / 2 - (Math.cos(ang) * th) / 2
  page.drawText(text, { x, y, size, font, color, opacity: 0.85, rotate: degrees(ann.rot) })
}

/**
 * Cria as áreas clicáveis (links) nas páginas já montadas. `pages` liga cada página do
 * documento em edição (PageItem.id) à página de saída correspondente.
 */
export function addLinks(doc: PDFDocument, anns: readonly Annotation[], pages: Map<string, PDFPage>): void {
  for (const ann of anns) {
    if (ann.type !== 'link') continue
    const page = pages.get(ann.pageId)
    if (!page) continue
    const r = boxOf(ann.a, ann.b)
    const target = ann.targetPageId ? pages.get(ann.targetPageId) : undefined
    const extra: Record<string, unknown> = {}
    if (ann.url) extra.A = doc.context.obj({ S: 'URI', URI: PDFString.of(ann.url) })
    else if (target) extra.Dest = doc.context.obj([target.ref, PDFName.of('Fit')])
    else continue
    const link = doc.context.obj({
      Type: 'Annot',
      Subtype: 'Link',
      Rect: [r.x, r.y, r.x + r.w, r.y + r.h],
      Border: [0, 0, 0],
    })
    for (const [k, v] of Object.entries(extra)) link.set(PDFName.of(k), v as PDFDict)
    page.node.addAnnot(doc.context.register(link))
  }
}
