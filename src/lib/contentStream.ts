/**
 * Remoção de texto do conteúdo de uma página PDF.
 *
 * Lê os operadores da página, acompanha a posição de cada trecho de texto
 * (matrizes de texto e de transformação) e apaga os operadores de texto
 * (Tj, TJ, ' e ") cujo início cai dentro das áreas pedidas. O resto do
 * conteúdo é mantido byte a byte.
 */
import {
  decodePDFRawStream,
  PDFArray,
  PDFDict,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  type PDFDocument,
  type PDFPage,
} from '@cantoo/pdf-lib'
import { Encodings, Font, FontNames } from '@pdf-lib/standard-fonts'

export interface Rect {
  x0: number
  y0: number
  x1: number
  y1: number
}

type Matrix = [number, number, number, number, number, number]
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]

function mul(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[1] * n[2],
    m[0] * n[1] + m[1] * n[3],
    m[2] * n[0] + m[3] * n[2],
    m[2] * n[1] + m[3] * n[3],
    m[4] * n[0] + m[5] * n[2] + n[4],
    m[4] * n[1] + m[5] * n[3] + n[5],
  ]
}

function apply(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
}

// ---------------------------------------------------------------- leitura

type Operand =
  | { t: 'num'; v: number }
  | { t: 'name'; v: string }
  | { t: 'str'; v: Uint8Array }
  | { t: 'arr'; v: Operand[] }
  | { t: 'other' }

export interface Op {
  op: string
  args: Operand[]
  /** Início (dos operandos) e fim (do operador) no conteúdo original. */
  start: number
  end: number
}

const WS = new Set([0, 9, 10, 12, 13, 32])
const DELIM = new Set([40, 41, 60, 62, 91, 93, 123, 125, 47, 37])

/** Separa o conteúdo de uma página em operadores com seus operandos. */
export function parseOps(src: Uint8Array): Op[] {
  const ops: Op[] = []
  let i = 0
  const n = src.length
  let args: Operand[] = []
  let argsStart = -1

  const skipWs = () => {
    while (i < n) {
      const c = src[i]
      if (WS.has(c)) i++
      else if (c === 37) {
        while (i < n && src[i] !== 10 && src[i] !== 13) i++
      } else break
    }
  }

  const readLiteral = (): Uint8Array => {
    i++ // (
    const out: number[] = []
    let depth = 1
    while (i < n) {
      const c = src[i++]
      if (c === 92) {
        const e = src[i++]
        if (e === 110) out.push(10)
        else if (e === 114) out.push(13)
        else if (e === 116) out.push(9)
        else if (e === 98) out.push(8)
        else if (e === 102) out.push(12)
        else if (e >= 48 && e <= 55) {
          let v = e - 48
          for (let k = 0; k < 2 && src[i] >= 48 && src[i] <= 55; k++) v = v * 8 + (src[i++] - 48)
          out.push(v & 255)
        } else if (e === 13) {
          if (src[i] === 10) i++
        } else if (e !== 10) out.push(e)
      } else if (c === 40) {
        depth++
        out.push(c)
      } else if (c === 41) {
        if (--depth === 0) break
        out.push(c)
      } else out.push(c)
    }
    return Uint8Array.from(out)
  }

  const readHex = (): Uint8Array => {
    i++ // <
    let hex = ''
    while (i < n && src[i] !== 62) {
      const c = src[i++]
      if (!WS.has(c)) hex += String.fromCharCode(c)
    }
    i++ // >
    if (hex.length % 2) hex += '0'
    const out = new Uint8Array(hex.length / 2)
    for (let k = 0; k < out.length; k++) out[k] = parseInt(hex.slice(k * 2, k * 2 + 2), 16) || 0
    return out
  }

  const readToken = (): string => {
    const s = i
    while (i < n && !WS.has(src[i]) && !DELIM.has(src[i])) i++
    return String.fromCharCode(...src.subarray(s, i))
  }

  const readOperand = (): Operand | null => {
    const c = src[i]
    if (c === 40) return { t: 'str', v: readLiteral() }
    if (c === 60) {
      if (src[i + 1] === 60) {
        // dicionário: pula até o >> correspondente
        let depth = 0
        while (i < n) {
          if (src[i] === 60 && src[i + 1] === 60) {
            depth++
            i += 2
          } else if (src[i] === 62 && src[i + 1] === 62) {
            depth--
            i += 2
            if (depth === 0) break
          } else if (src[i] === 40) readLiteral()
          else i++
        }
        return { t: 'other' }
      }
      return { t: 'str', v: readHex() }
    }
    if (c === 47) {
      i++
      return { t: 'name', v: readToken() }
    }
    if (c === 91) {
      i++
      const arr: Operand[] = []
      for (;;) {
        skipWs()
        if (i >= n) break
        if (src[i] === 93) {
          i++
          break
        }
        const o = readOperand()
        if (o) arr.push(o)
        else i++
      }
      return { t: 'arr', v: arr }
    }
    if ((c >= 48 && c <= 57) || c === 43 || c === 45 || c === 46) {
      const tok = readToken()
      return { t: 'num', v: Number(tok) || 0 }
    }
    return null
  }

  while (i < n) {
    skipWs()
    if (i >= n) break
    if (argsStart < 0) argsStart = i
    const operand = readOperand()
    if (operand) {
      args.push(operand)
      continue
    }
    const tokStart = i
    const tok = readToken()
    if (!tok) {
      i++ // delimitador solto
      continue
    }
    if (tok === 'BI') {
      // Imagem embutida: dados binários até "EI" isolado.
      while (
        i < n &&
        !(src[i - 1] !== undefined && WS.has(src[i - 1]) && src[i] === 69 && src[i + 1] === 73 && (i + 2 >= n || WS.has(src[i + 2])))
      )
        i++
      i += 2
      ops.push({ op: 'BI', args: [], start: argsStart, end: i })
    } else {
      ops.push({ op: tok, args, start: argsStart, end: tokStart + tok.length })
    }
    args = []
    argsStart = -1
  }
  return ops
}

// ---------------------------------------------------------------- fontes

interface FontWidths {
  /** Bytes por código de caractere (2 para fontes compostas). */
  bytes: 1 | 2
  /** Largura do código em milésimos de unidade de texto, ou undefined se não for possível saber. */
  width(code: number): number | undefined
}

function num(o: unknown): number | undefined {
  return o instanceof PDFNumber ? o.asNumber() : undefined
}

function fontWidths(doc: PDFDocument, font: PDFDict | undefined): FontWidths {
  const unknown: FontWidths = { bytes: 1, width: () => undefined }
  if (!font) return unknown
  const subtype = font.lookupMaybe(PDFName.of('Subtype'), PDFName)?.asString()
  if (subtype === '/Type0') {
    const desc = font.lookupMaybe(PDFName.of('DescendantFonts'), PDFArray)?.lookupMaybe(0, PDFDict)
    const dw = num(desc?.lookup(PDFName.of('DW'))) ?? 1000
    const map = new Map<number, number>()
    const w = desc?.lookupMaybe(PDFName.of('W'), PDFArray)
    if (w) {
      for (let k = 0; k < w.size();) {
        const first = num(w.lookup(k))
        const next = w.lookup(k + 1)
        if (first === undefined) break
        if (next instanceof PDFArray) {
          for (let j = 0; j < next.size(); j++) map.set(first + j, num(next.lookup(j)) ?? dw)
          k += 2
        } else {
          const last = num(next) ?? first
          const width = num(w.lookup(k + 2)) ?? dw
          for (let c = first; c <= last; c++) map.set(c, width)
          k += 3
        }
      }
    }
    return { bytes: 2, width: (c) => map.get(c) ?? dw }
  }
  const widths = font.lookupMaybe(PDFName.of('Widths'), PDFArray)
  const firstChar = num(font.lookup(PDFName.of('FirstChar'))) ?? 0
  if (subtype === '/Type3') return unknown
  if (!widths) {
    // As 14 fontes padrão do PDF podem vir sem /Widths: usa as medidas conhecidas delas.
    const std = standardMetrics(font.lookupMaybe(PDFName.of('BaseFont'), PDFName)?.asString() ?? '')
    return std ? { bytes: 1, width: std } : unknown
  }
  const missing = num(font.lookupMaybe(PDFName.of('FontDescriptor'), PDFDict)?.lookup(PDFName.of('MissingWidth'))) ?? 0
  void doc
  return { bytes: 1, width: (c) => num(widths.lookup(c - firstChar)) ?? missing }
}

const STANDARD_ALIASES: Record<string, FontNames> = {
  helvetica: FontNames.Helvetica,
  'helvetica-bold': FontNames.HelveticaBold,
  'helvetica-oblique': FontNames.HelveticaOblique,
  'helvetica-boldoblique': FontNames.HelveticaBoldOblique,
  arial: FontNames.Helvetica,
  'arial,bold': FontNames.HelveticaBold,
  'arial-boldmt': FontNames.HelveticaBold,
  arialmt: FontNames.Helvetica,
  'times-roman': FontNames.TimesRoman,
  'times-bold': FontNames.TimesRomanBold,
  'times-italic': FontNames.TimesRomanItalic,
  'times-bolditalic': FontNames.TimesRomanBoldItalic,
  timesnewroman: FontNames.TimesRoman,
  timesnewromanpsmt: FontNames.TimesRoman,
  courier: FontNames.Courier,
  'courier-bold': FontNames.CourierBold,
  'courier-oblique': FontNames.CourierOblique,
  'courier-boldoblique': FontNames.CourierBoldOblique,
  couriernew: FontNames.Courier,
}

let winAnsiNames: Map<number, string> | null = null

/** Larguras das fontes padrão, para códigos na codificação WinAnsi. */
function standardMetrics(baseFont: string): ((code: number) => number | undefined) | null {
  const name = baseFont
    .replace(/^\//, '')
    .replace(/^[A-Z]{6}\+/, '')
    .toLowerCase()
  const std = STANDARD_ALIASES[name]
  if (!std) return null
  if (!winAnsiNames) {
    winAnsiNames = new Map()
    for (const cp of Encodings.WinAnsi.supportedCodePoints) {
      const { code, name: glyph } = Encodings.WinAnsi.encodeUnicodeCodePoint(cp)
      winAnsiNames.set(code, glyph)
    }
  }
  const metrics = Font.load(std)
  const names = winAnsiNames
  return (code) => {
    const glyph = names.get(code)
    const w = glyph ? metrics.getWidthOfGlyph(glyph) : undefined
    return typeof w === 'number' ? w : undefined
  }
}

// ---------------------------------------------------------------- remoção

interface Plan {
  /** Operadores de texto encontrados dentro das áreas. */
  found: number
  remove: Set<number>
}

function inside(rects: Rect[], x: number, y: number): boolean {
  return rects.some((r) => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1)
}

/**
 * Decide quais operadores de texto apagar. Um trecho só é apagado se o texto
 * que vem depois dele na mesma linha continuar no lugar certo: quando a largura
 * do trecho não pode ser calculada e há texto mantido logo depois, ele fica.
 */
function plan(ops: Op[], fonts: (name: string) => FontWidths, rects: Rect[]): Plan {
  let keepForced = new Set<number>()
  for (let attempt = 0; attempt < 8; attempt++) {
    const remove = new Set<number>()
    let found = 0
    let conflict = -1
    const stack: Matrix[] = []
    let ctm: Matrix = IDENTITY
    let tm: Matrix = IDENTITY
    let tlm: Matrix = IDENTITY
    let tl = 0
    let tc = 0
    let tw = 0
    let th = 1
    let ts = 0
    let fs = 0
    let font: FontWidths = { bytes: 1, width: () => undefined }
    // Posição incerta: índice do operador apagado cuja largura não se sabe.
    let uncertainSince = -1
    let positionKnown = true

    const nextLine = () => {
      tlm = mul([1, 0, 0, 1, 0, -tl], tlm)
      tm = tlm
      uncertainSince = -1
      positionKnown = true
    }

    const show = (idx: number, parts: Operand[]) => {
      const origin = apply(mul(tm, ctm), 0, ts + fs * 0.25)
      const isInside = positionKnown && inside(rects, origin[0], origin[1])
      if (isInside) found++
      const removing = isInside && !keepForced.has(idx)
      if (!removing && uncertainSince >= 0 && conflict < 0) conflict = uncertainSince
      // Avança a posição pela largura do texto.
      let tx = 0
      let ok = true
      for (const p of parts) {
        if (p.t === 'num') tx -= (p.v / 1000) * fs * th
        else if (p.t === 'str') {
          const b = p.v
          for (let k = 0; k + font.bytes <= b.length; k += font.bytes) {
            const code = font.bytes === 2 ? (b[k] << 8) | b[k + 1] : b[k]
            const w = font.width(code)
            if (w === undefined) ok = false
            tx += ((w ?? 0) / 1000) * fs + tc + (font.bytes === 1 && code === 32 ? tw : 0)
          }
        }
      }
      tm = mul([1, 0, 0, 1, tx * th, 0], tm)
      if (removing) {
        remove.add(idx)
        if (!ok) uncertainSince = idx
      }
      if (!ok) positionKnown = false
    }

    ops.forEach((o, idx) => {
      const a = o.args
      const nums = a.map((x) => (x.t === 'num' ? x.v : 0))
      switch (o.op) {
        case 'q':
          stack.push(ctm)
          break
        case 'Q':
          ctm = stack.pop() ?? IDENTITY
          break
        case 'cm':
          ctm = mul(nums as Matrix, ctm)
          break
        case 'BT':
          tm = tlm = IDENTITY
          uncertainSince = -1
          positionKnown = true
          break
        case 'Td':
          tlm = mul([1, 0, 0, 1, nums[0], nums[1]], tlm)
          tm = tlm
          uncertainSince = -1
          positionKnown = true
          break
        case 'TD':
          tl = -nums[1]
          tlm = mul([1, 0, 0, 1, nums[0], nums[1]], tlm)
          tm = tlm
          uncertainSince = -1
          positionKnown = true
          break
        case 'Tm':
          tlm = tm = nums as Matrix
          uncertainSince = -1
          positionKnown = true
          break
        case 'T*':
          nextLine()
          break
        case 'TL':
          tl = nums[0]
          break
        case 'Tc':
          tc = nums[0]
          break
        case 'Tw':
          tw = nums[0]
          break
        case 'Tz':
          th = nums[0] / 100
          break
        case 'Ts':
          ts = nums[0]
          break
        case 'Tf':
          font = fonts(a[0]?.t === 'name' ? a[0].v : '')
          fs = nums[1]
          break
        case 'Tj':
          show(idx, a.slice(0, 1))
          break
        case 'TJ':
          show(idx, a[0]?.t === 'arr' ? a[0].v : [])
          break
        case "'":
          nextLine()
          show(idx, a.slice(0, 1))
          break
        case '"':
          tw = nums[0]
          tc = nums[1]
          nextLine()
          show(idx, a.slice(2, 3))
          break
        case 'ET':
          uncertainSince = -1
          break
      }
    })
    if (conflict < 0) return { found, remove }
    keepForced = new Set([...keepForced, conflict])
  }
  return { found: 0, remove: new Set() }
}

/** Monta o conteúdo sem os operadores apagados. ' e " mantêm a mudança de linha (viram T*). */
function rebuild(src: Uint8Array, ops: Op[], remove: Set<number>): Uint8Array {
  const parts: Uint8Array[] = []
  let pos = 0
  const enc = new TextEncoder()
  ops.forEach((o, idx) => {
    if (!remove.has(idx)) return
    parts.push(src.subarray(pos, o.start))
    if (o.op === "'") parts.push(enc.encode(' T* '))
    else if (o.op === '"') {
      const [aw, ac] = o.args.map((x) => (x.t === 'num' ? x.v : 0))
      parts.push(enc.encode(` ${aw} Tw ${ac} Tc T* `))
    } else parts.push(enc.encode(' '))
    pos = o.end
  })
  parts.push(src.subarray(pos))
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0))
  let k = 0
  for (const p of parts) {
    out.set(p, k)
    k += p.length
  }
  return out
}

function pageContent(page: PDFPage): Uint8Array | null {
  const contents = page.node.Contents()
  const streams: PDFRawStream[] = []
  const add = (o: unknown) => {
    const s = o instanceof PDFRef ? page.doc.context.lookup(o) : o
    if (s instanceof PDFRawStream) streams.push(s)
    else return false
    return true
  }
  if (!contents) return null
  if (contents instanceof PDFArray) {
    for (let k = 0; k < contents.size(); k++) if (!add(contents.get(k))) return null
  } else if (!add(contents)) return null
  const chunks = streams.map((s) => decodePDFRawStream(s).decode())
  const out = new Uint8Array(chunks.reduce((s, c) => s + c.length + 1, 0))
  let k = 0
  for (const c of chunks) {
    out.set(c, k)
    out[k + c.length] = 10
    k += c.length + 1
  }
  return out
}

/**
 * Apaga do conteúdo da página o texto que começa dentro das áreas dadas
 * (coordenadas do PDF). Deve ser chamada antes de desenhar qualquer coisa na página.
 * Devolve quantos trechos estavam nas áreas e quantos foram apagados.
 */
export function removeTextInRects(doc: PDFDocument, page: PDFPage, rects: Rect[]): { found: number; removed: number } {
  let src: Uint8Array | null
  try {
    src = pageContent(page)
  } catch {
    src = null
  }
  if (!src || rects.length === 0) return { found: 0, removed: 0 }
  const ops = parseOps(src)
  const fontDict = page.node.Resources()?.lookupMaybe(PDFName.of('Font'), PDFDict)
  const cache = new Map<string, FontWidths>()
  const fonts = (name: string) => {
    let f = cache.get(name)
    if (!f) {
      f = fontWidths(doc, fontDict?.lookupMaybe(PDFName.of(name), PDFDict))
      cache.set(name, f)
    }
    return f
  }
  const { found, remove } = plan(ops, fonts, rects)
  if (remove.size === 0) return { found, removed: 0 }
  const stream = doc.context.flateStream(rebuild(src, ops, remove))
  page.node.set(PDFName.of('Contents'), doc.context.register(stream))
  return { found, removed: remove.size }
}

// ---------------------------------------------------------------- tarja

function boxOfPoints(pts: [number, number][]): Rect {
  const xs = pts.map((p) => p[0])
  const ys = pts.map((p) => p[1])
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }
}

function hits(rects: Rect[], b: Rect): boolean {
  return rects.some((r) => b.x0 < r.x1 && b.x1 > r.x0 && b.y0 < r.y1 && b.y1 > r.y0)
}

function hex(bytes: number[]): string {
  return '<' + bytes.map((b) => b.toString(16).padStart(2, '0')).join('') + '>'
}

/**
 * Tarja: apaga do conteúdo da página cada letra que encosta nas áreas, mantendo o
 * resto da linha no lugar (as letras apagadas viram um espaço do mesmo tamanho).
 * Quando a largura das letras não é conhecida, apaga o trecho inteiro.
 * Imagens e objetos de formulário que encostam nas áreas não podem ser cortados
 * aqui: `needsRaster` avisa que a página precisa virar imagem.
 */
export function redactInRects(doc: PDFDocument, page: PDFPage, rects: Rect[]): { glyphs: number; needsRaster: boolean } {
  let src: Uint8Array | null
  try {
    src = pageContent(page)
  } catch {
    src = null
  }
  if (rects.length === 0) return { glyphs: 0, needsRaster: false }
  // Conteúdo que não dá para ler: só a página inteira como imagem é segura.
  if (!src) return { glyphs: 0, needsRaster: page.node.Contents() !== undefined }
  const ops = parseOps(src)
  const resources = page.node.Resources()
  const fontDict = resources?.lookupMaybe(PDFName.of('Font'), PDFDict)
  const xobjects = resources?.lookupMaybe(PDFName.of('XObject'), PDFDict)
  const cache = new Map<string, FontWidths>()
  const fonts = (name: string) => {
    let f = cache.get(name)
    if (!f) {
      f = fontWidths(doc, fontDict?.lookupMaybe(PDFName.of(name), PDFDict))
      cache.set(name, f)
    }
    return f
  }

  const replace = new Map<number, string>()
  let glyphs = 0
  let needsRaster = false
  const stack: Matrix[] = []
  let ctm: Matrix = IDENTITY
  let tm: Matrix = IDENTITY
  let tlm: Matrix = IDENTITY
  let tl = 0
  let tc = 0
  let tw = 0
  let th = 1
  let ts = 0
  let fs = 0
  let font: FontWidths = { bytes: 1, width: () => undefined }

  const nextLine = () => {
    tlm = mul([1, 0, 0, 1, 0, -tl], tlm)
    tm = tlm
  }

  /** Mostra um texto; devolve o novo TJ se alguma letra caiu na tarja, '' para apagar tudo, ou null. */
  const show = (parts: Operand[]): string | null => {
    const trm = mul(tm, ctm)
    let tx = 0
    let touched = false
    let unknown = false
    const out: string[] = []
    let pending: number[] = []
    let gap = 0
    const flush = () => {
      if (pending.length) out.push(hex(pending))
      pending = []
    }
    for (const p of parts) {
      if (p.t === 'num') {
        tx -= (p.v / 1000) * fs * th
        flush()
        gap += p.v
      } else if (p.t === 'str') {
        const b = p.v
        for (let k = 0; k + font.bytes <= b.length; k += font.bytes) {
          const code = font.bytes === 2 ? (b[k] << 8) | b[k + 1] : b[k]
          const w = font.width(code)
          if (w === undefined) unknown = true
          const advance = ((w ?? 0) / 1000) * fs + tc + (font.bytes === 1 && code === 32 ? tw : 0)
          const box = boxOfPoints([
            apply(trm, tx, ts - 0.25 * fs),
            apply(trm, tx + Math.max(advance, fs * 0.3) * th, ts - 0.25 * fs),
            apply(trm, tx, ts + 0.95 * fs),
            apply(trm, tx + Math.max(advance, fs * 0.3) * th, ts + 0.95 * fs),
          ])
          if (hits(rects, box)) {
            touched = true
            glyphs++
            flush()
            // Espaço do tamanho da letra apagada (em milésimos, com sinal do TJ).
            gap -= fs ? (advance * 1000) / fs : 0
          } else {
            if (gap) out.push(String(Math.round(gap * 1000) / 1000))
            gap = 0
            for (let j = 0; j < font.bytes; j++) pending.push(b[k + j])
          }
          tx += advance * th
        }
      }
    }
    flush()
    tm = mul([1, 0, 0, 1, tx, 0], tm)
    if (!touched) return null
    if (unknown) return ''
    if (gap) out.push(String(Math.round(gap * 1000) / 1000))
    return `[${out.join(' ')}] TJ`
  }

  const placed = (m: Matrix, bbox: Rect) =>
    boxOfPoints([apply(m, bbox.x0, bbox.y0), apply(m, bbox.x1, bbox.y0), apply(m, bbox.x0, bbox.y1), apply(m, bbox.x1, bbox.y1)])

  ops.forEach((o, idx) => {
    const a = o.args
    const nums = a.map((x) => (x.t === 'num' ? x.v : 0))
    let r: string | null = null
    switch (o.op) {
      case 'q':
        stack.push(ctm)
        break
      case 'Q':
        ctm = stack.pop() ?? IDENTITY
        break
      case 'cm':
        ctm = mul(nums as Matrix, ctm)
        break
      case 'BT':
        tm = tlm = IDENTITY
        break
      case 'Td':
        tlm = mul([1, 0, 0, 1, nums[0], nums[1]], tlm)
        tm = tlm
        break
      case 'TD':
        tl = -nums[1]
        tlm = mul([1, 0, 0, 1, nums[0], nums[1]], tlm)
        tm = tlm
        break
      case 'Tm':
        tlm = tm = nums as Matrix
        break
      case 'T*':
        nextLine()
        break
      case 'TL':
        tl = nums[0]
        break
      case 'Tc':
        tc = nums[0]
        break
      case 'Tw':
        tw = nums[0]
        break
      case 'Tz':
        th = nums[0] / 100
        break
      case 'Ts':
        ts = nums[0]
        break
      case 'Tf':
        font = fonts(a[0]?.t === 'name' ? a[0].v : '')
        fs = nums[1]
        break
      case 'Tj':
        r = show(a.slice(0, 1))
        break
      case 'TJ':
        r = show(a[0]?.t === 'arr' ? a[0].v : [])
        break
      case "'":
        nextLine()
        r = show(a.slice(0, 1))
        if (r !== null) r = 'T* ' + r
        break
      case '"':
        tw = nums[0]
        tc = nums[1]
        nextLine()
        r = show(a.slice(2, 3))
        if (r !== null) r = `${nums[0]} Tw ${nums[1]} Tc T* ` + r
        break
      case 'BI':
        if (hits(rects, placed(ctm, { x0: 0, y0: 0, x1: 1, y1: 1 }))) needsRaster = true
        break
      case 'Do': {
        const name = a[0]?.t === 'name' ? a[0].v : ''
        const xo = xobjects?.lookup(PDFName.of(name))
        if (!(xo instanceof PDFRawStream)) break
        const sub = xo.dict.lookupMaybe(PDFName.of('Subtype'), PDFName)?.asString()
        if (sub === '/Image') {
          if (hits(rects, placed(ctm, { x0: 0, y0: 0, x1: 1, y1: 1 }))) needsRaster = true
        } else if (sub === '/Form') {
          const bb = xo.dict.lookupMaybe(PDFName.of('BBox'), PDFArray)
          const mat = xo.dict.lookupMaybe(PDFName.of('Matrix'), PDFArray)
          const m = (mat ? [0, 1, 2, 3, 4, 5].map((k) => num(mat.lookup(k)) ?? 0) : IDENTITY) as Matrix
          const box = bb
            ? { x0: num(bb.lookup(0)) ?? 0, y0: num(bb.lookup(1)) ?? 0, x1: num(bb.lookup(2)) ?? 0, y1: num(bb.lookup(3)) ?? 0 }
            : null
          if (!box || hits(rects, placed(mul(m, ctm), box))) needsRaster = true
        }
        break
      }
    }
    if (r !== null) replace.set(idx, r)
  })

  if (replace.size) {
    const enc = new TextEncoder()
    const parts: Uint8Array[] = []
    let pos = 0
    ops.forEach((o, idx) => {
      const r = replace.get(idx)
      if (r === undefined) return
      parts.push(src.subarray(pos, o.start), enc.encode(` ${r || (o.op === "'" ? 'T*' : o.op === '"' ? 'T*' : '')} `))
      pos = o.end
    })
    parts.push(src.subarray(pos))
    const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0))
    let k = 0
    for (const p of parts) {
      out.set(p, k)
      k += p.length
    }
    page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(out)))
  }
  return { glyphs, needsRaster }
}
