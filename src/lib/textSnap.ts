import type { Pt } from './annotations'

/** Trecho de texto horizontal de uma página, no espaço do PDF. */
export interface TextBox {
  x: number
  /** Linha de base. */
  y: number
  width: number
  /** Altura aproximada (tamanho da fonte). */
  height: number
  chars: number
  /** O texto do trecho (usado pela edição de texto). */
  str?: string
  family?: 'sans' | 'serif' | 'mono'
  bold?: boolean
  italic?: boolean
}

interface Line {
  y0: number
  y1: number
  boxes: TextBox[]
}

const ASCENT = 0.85
const DESCENT = 0.22

function vspan(b: TextBox): [number, number] {
  return [b.y - b.height * DESCENT, b.y + b.height * ASCENT]
}

function groupLines(boxes: TextBox[]): Line[] {
  const lines: Line[] = []
  for (const b of [...boxes].sort((p, q) => q.y - p.y || p.x - q.x)) {
    const [y0, y1] = vspan(b)
    const line = lines.find((l) => Math.abs((l.y0 + l.y1) / 2 - (y0 + y1) / 2) < b.height * 0.5)
    if (line) {
      line.boxes.push(b)
      line.y0 = Math.min(line.y0, y0)
      line.y1 = Math.max(line.y1, y1)
    } else {
      lines.push({ y0, y1, boxes: [b] })
    }
  }
  return lines.sort((p, q) => q.y1 - p.y1)
}

/** Recorta o trecho [x0, x1] de uma linha, arredondando para letras inteiras. */
function clipLine(line: Line, x0: number, x1: number): [number, number] | null {
  let lo = Infinity
  let hi = -Infinity
  for (const b of line.boxes) {
    const s = Math.max(x0, b.x)
    const e = Math.min(x1, b.x + b.width)
    if (e <= s) continue
    const cw = b.width / Math.max(1, b.chars)
    lo = Math.min(lo, b.x + Math.floor((s - b.x) / cw + 0.3) * cw)
    hi = Math.max(hi, b.x + Math.ceil((e - b.x) / cw - 0.3) * cw)
  }
  return hi > lo ? [lo, hi] : null
}

/**
 * Converte um arraste de `start` até `end` numa seleção de texto em fluxo,
 * como num leitor de PDF: a primeira linha começa no ponto inicial, as do meio
 * vão inteiras e a última termina no ponto final. Devolve um retângulo por linha,
 * ou lista vazia se não houver texto ali.
 */
export function snapToText(boxes: TextBox[], start: Pt, end: Pt): [Pt, Pt][] {
  const [top, bottom] = start[1] >= end[1] ? [start, end] : [end, start]
  const lines = groupLines(boxes).filter((l) => l.y1 >= bottom[1] && l.y0 <= top[1])
  const out: [Pt, Pt][] = []
  lines.forEach((line, i) => {
    let x0 = -Infinity
    let x1 = Infinity
    if (lines.length === 1) {
      x0 = Math.min(start[0], end[0])
      x1 = Math.max(start[0], end[0])
    } else if (i === 0) {
      x0 = top[0]
    } else if (i === lines.length - 1) {
      x1 = bottom[0]
    }
    const clip = clipLine(line, x0, x1)
    if (clip)
      out.push([
        [clip[0], line.y0],
        [clip[1], line.y1],
      ])
  })
  return out
}
