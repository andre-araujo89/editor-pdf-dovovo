import type { TextBox } from './textSnap'

export type FontFamily = 'sans' | 'serif' | 'mono'

export interface FontStyle {
  family: FontFamily
  bold: boolean
  italic: boolean
}

/** Um parágrafo (ou linha solta) de texto da página, no espaço do PDF. */
export interface TextBlock {
  /** Texto das linhas, unidas por espaço. */
  text: string
  lines: string[]
  /** Canto esquerdo da linha de base da primeira linha. */
  x: number
  baseline: number
  width: number
  /** Limites verticais do bloco (y0 embaixo, y1 em cima). */
  y0: number
  y1: number
  size: number
  /** Distância entre linhas de base. */
  lineHeight: number
  font: FontStyle
}

interface Line {
  boxes: TextBox[]
  x0: number
  x1: number
  baseline: number
  size: number
  text: string
}

const ASCENT = 0.85
const DESCENT = 0.22

function buildLines(boxes: TextBox[]): Line[] {
  const groups: TextBox[][] = []
  for (const b of [...boxes].sort((p, q) => q.y - p.y || p.x - q.x)) {
    const g = groups.find((l) => Math.abs(l[0].y - b.y) < Math.max(l[0].height, b.height) * 0.4)
    if (g) g.push(b)
    else groups.push([b])
  }
  // Trechos na mesma altura mas muito afastados (colunas, tabelas) viram linhas separadas.
  const split: TextBox[][] = []
  for (const g of groups) {
    g.sort((p, q) => p.x - q.x)
    let cur: TextBox[] = []
    for (const b of g) {
      const prev = cur[cur.length - 1]
      if (prev && b.x - (prev.x + prev.width) > Math.max(prev.height, b.height) * 2.5) {
        split.push(cur)
        cur = []
      }
      cur.push(b)
    }
    split.push(cur)
  }
  return split.map((g) => {
    let text = ''
    let end = -Infinity
    for (const b of g) {
      const gap = b.x - end
      const s = b.str ?? ''
      if (text && gap > b.height * 0.15 && !text.endsWith(' ') && !s.startsWith(' ')) text += ' '
      text += s
      end = b.x + b.width
    }
    const size = Math.max(...g.map((b) => b.height))
    return { boxes: g, x0: g[0].x, x1: end, baseline: g[0].y, size, text: text.replace(/\s+/g, ' ').trim() }
  })
}

function styleOf(line: Line): FontStyle {
  // O estilo do trecho mais longo da linha.
  const main = [...line.boxes].sort((p, q) => q.width - p.width)[0]
  return { family: main.family ?? 'sans', bold: !!main.bold, italic: !!main.italic }
}

/**
 * Agrupa o texto da página em blocos editáveis: linhas seguidas, alinhadas à esquerda,
 * com o mesmo tamanho de letra e espaçamento normal viram um parágrafo.
 */
export function buildBlocks(boxes: TextBox[]): TextBlock[] {
  const lines = buildLines(boxes.filter((b) => b.str?.trim())).sort((p, q) => q.baseline - p.baseline)
  const blocks: { lines: Line[] }[] = []
  for (const line of lines) {
    const last = blocks[blocks.length - 1]
    const prev = last?.lines[last.lines.length - 1]
    const joins =
      prev &&
      Math.abs(prev.x0 - line.x0) < line.size * 1.5 &&
      Math.abs(prev.size - line.size) < line.size * 0.15 &&
      prev.baseline - line.baseline > 0 &&
      prev.baseline - line.baseline < line.size * 1.8 &&
      // Linhas lado a lado (colunas) não se juntam.
      line.x0 < prev.x1
    if (joins) last.lines.push(line)
    else blocks.push({ lines: [line] })
  }
  return blocks.map(({ lines: ls }) => {
    const first = ls[0]
    const last = ls[ls.length - 1]
    const size = first.size
    return {
      text: ls.map((l) => l.text).join(' '),
      lines: ls.map((l) => l.text),
      x: Math.min(...ls.map((l) => l.x0)),
      baseline: first.baseline,
      width: Math.max(...ls.map((l) => l.x1)) - Math.min(...ls.map((l) => l.x0)),
      y0: last.baseline - last.size * DESCENT,
      y1: first.baseline + first.size * ASCENT,
      size,
      lineHeight: ls.length > 1 ? (first.baseline - last.baseline) / (ls.length - 1) : size * 1.2,
      font: styleOf(first),
    }
  })
}

/**
 * Quebra o texto em linhas que cabem em `maxWidth`, respeitando quebras de linha digitadas.
 * `measure` devolve a largura de um texto no tamanho usado.
 */
export function wrapText(text: string, measure: (s: string) => number, maxWidth: number): string[] {
  const out: string[] = []
  for (const para of text.split('\n')) {
    const words = para.split(/ +/)
    let line = ''
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word
      if (!line || measure(candidate) <= maxWidth) {
        line = candidate
      } else {
        out.push(line)
        line = word
      }
    }
    out.push(line)
  }
  return out
}
