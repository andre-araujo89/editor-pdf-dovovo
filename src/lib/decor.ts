/**
 * Cabeçalho, rodapé, números de página e marca d'água: aplicados a todas as páginas
 * ao salvar, sempre em pé na orientação em que a página aparece.
 */
import { degrees, rgb, StandardFonts, type PDFDocument, type PDFFont, type PDFPage } from '@cantoo/pdf-lib'

export type Align = 'left' | 'center' | 'right'

export interface Decor {
  header: string
  headerAlign: Align
  footer: string
  footerAlign: Align
  /** Texto com {n} (número da página) e {total}; vazio = sem numeração. */
  numbering: string
  numberingAlign: Align
  /** Primeiro número da numeração. */
  start: number
  watermark: string
  /** Tamanho da letra de cabeçalho, rodapé e números, em pontos. */
  size: number
}

export const EMPTY_DECOR: Decor = {
  header: '',
  headerAlign: 'center',
  footer: '',
  footerAlign: 'center',
  numbering: '',
  numberingAlign: 'right',
  start: 1,
  watermark: '',
  size: 10,
}

/** Distância da borda da página, em pontos. */
export const DECOR_MARGIN = 24

export function hasDecor(d: Decor | null | undefined): d is Decor {
  return !!d && !!(d.header.trim() || d.footer.trim() || d.numbering.trim() || d.watermark.trim())
}

/** Troca {n}, {total} e {data} pelo valor de cada página. */
export function fillDecorText(text: string, index: number, total: number, start: number): string {
  const today = new Date().toLocaleDateString('pt-BR')
  return text
    .replaceAll('{n}', String(start + index))
    .replaceAll('{total}', String(start + total - 1))
    .replaceAll('{data}', today)
}

/** Linhas de texto da página: cabeçalho em cima, rodapé e numeração embaixo. */
export function decorLines(d: Decor, index: number, total: number): { where: 'top' | 'bottom'; align: Align; text: string; row: number }[] {
  const out: { where: 'top' | 'bottom'; align: Align; text: string; row: number }[] = []
  if (d.header.trim()) out.push({ where: 'top', align: d.headerAlign, text: fillDecorText(d.header, index, total, d.start), row: 0 })
  const bottom: { align: Align; text: string }[] = []
  if (d.footer.trim()) bottom.push({ align: d.footerAlign, text: fillDecorText(d.footer, index, total, d.start) })
  if (d.numbering.trim()) bottom.push({ align: d.numberingAlign, text: fillDecorText(d.numbering, index, total, d.start) })
  // Rodapé e numeração no mesmo lado ficam em linhas diferentes.
  bottom.forEach((b, i) => {
    const row = i > 0 && bottom[0].align === b.align ? 1 : 0
    out.push({ where: 'bottom', ...b, row })
  })
  return out
}

function safe(font: PDFFont, text: string): string {
  const ok = new Set(font.getCharacterSet())
  return Array.from(text)
    .map((ch) => (ok.has(ch.codePointAt(0)!) ? ch : '?'))
    .join('')
}

/** Converte um ponto na página como ela aparece (origem embaixo à esquerda) para o espaço do PDF. */
function toPdf(page: PDFPage, u: number, v: number): { x: number; y: number } {
  const box = page.getCropBox()
  const x0 = box.x
  const y0 = box.y
  const x1 = box.x + box.width
  const y1 = box.y + box.height
  switch ((((page.getRotation().angle % 360) + 360) % 360) as 0 | 90 | 180 | 270) {
    case 90:
      return { x: x1 - v, y: y0 + u }
    case 180:
      return { x: x1 - u, y: y1 - v }
    case 270:
      return { x: x0 + v, y: y1 - u }
    default:
      return { x: x0 + u, y: y0 + v }
  }
}

export async function drawDecor(
  doc: PDFDocument,
  page: PDFPage,
  d: Decor,
  index: number,
  total: number,
  cache: Map<string, PDFFont>,
): Promise<void> {
  const font = cache.get('regular') ?? (await doc.embedFont(StandardFonts.Helvetica))
  cache.set('regular', font)
  const bold = cache.get('bold') ?? (await doc.embedFont(StandardFonts.HelveticaBold))
  cache.set('bold', bold)
  const rot = ((page.getRotation().angle % 360) + 360) % 360
  const box = page.getCropBox()
  const W = rot === 90 || rot === 270 ? box.height : box.width
  const H = rot === 90 || rot === 270 ? box.width : box.height
  const gray = rgb(0.25, 0.25, 0.25)

  for (const line of decorLines(d, index, total)) {
    const text = safe(font, line.text)
    const w = font.widthOfTextAtSize(text, d.size)
    const u = line.align === 'left' ? DECOR_MARGIN : line.align === 'right' ? W - DECOR_MARGIN - w : (W - w) / 2
    const v = line.where === 'top' ? H - DECOR_MARGIN - d.size * 0.8 : DECOR_MARGIN + line.row * d.size * 1.4
    const p = toPdf(page, u, v)
    page.drawText(text, { x: p.x, y: p.y, size: d.size, font, color: gray, rotate: degrees(rot) })
  }

  if (d.watermark.trim()) {
    const text = safe(bold, d.watermark.trim())
    const diag = Math.hypot(W, H)
    const size = Math.min(120, (diag * 0.7) / Math.max(1, bold.widthOfTextAtSize(text, 1)))
    const w = bold.widthOfTextAtSize(text, size)
    const h = size * 0.7
    // Texto inclinado 45° passando pelo centro da página.
    const ang = Math.atan2(H, W)
    const u = W / 2 - (Math.cos(ang) * w) / 2 + (Math.sin(ang) * h) / 2
    const v = H / 2 - (Math.sin(ang) * w) / 2 - (Math.cos(ang) * h) / 2
    const p = toPdf(page, u, v)
    page.drawText(text, {
      x: p.x,
      y: p.y,
      size,
      font: bold,
      color: rgb(0.55, 0.55, 0.6),
      opacity: 0.25,
      rotate: degrees(rot + (ang * 180) / Math.PI),
    })
  }
}
