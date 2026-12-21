import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { cssFontFor, metricsFont, safeText } from '../lib/fonts'
import { buildBlocks, wrapText, type FontStyle, type TextBlock } from '../lib/textBlocks'
import { InlineTextEditor } from './InlineTextEditor'
import {
  arrowHead,
  boxOf,
  isResizable,
  moveAnnotation,
  stampLayout,
  type LinkAnnotation,
  NOTE_SIZE,
  TEXT_LINE_HEIGHT,
  type Annotation,
  type Pt,
  type TextAnnotation,
  type TextEditAnnotation,
  type Tool,
} from '../lib/annotations'
import { newId } from '../lib/document'
import type { PageViewport } from '../lib/pdfjs'
import { snapToText, type TextBox } from '../lib/textSnap'

export interface PendingImage {
  src: string
  width: number
  height: number
}

const TEXT_TOOLS: Tool[] = ['highlight', 'underline', 'strike']
/** Ferramentas que precisam conhecer o texto da página. */
const NEEDS_TEXT: Tool[] = [...TEXT_TOOLS, 'edittext']

/** Distância (em múltiplos do tamanho da letra) do topo da linha até a linha de base, por família, com entrelinha L. */
const BASELINE_FROM_CENTER: Record<FontStyle['family'], number> = { sans: 0.3465, serif: 0.3375, mono: 0.2665 }

const SANS: FontStyle = { family: 'sans', bold: false, italic: false }

type Editor =
  | { kind: 'block'; block: TextBlock; existing?: TextEditAnnotation; fg: string; bg: string; text: string; wrap: boolean }
  | { kind: 'text'; anchor: Pt; existing?: TextAnnotation; text: string }

/** Cor do texto (a mais distante do fundo) e do fundo (a mais comum) numa área do desenho da página. */
function sampleColors(canvas: HTMLCanvasElement | null, box: { x: number; y: number; w: number; h: number }): { fg: string; bg: string } {
  const fallback = { fg: '#000000', bg: '#ffffff' }
  if (!canvas || !canvas.clientWidth) return fallback
  const k = canvas.width / canvas.clientWidth
  const x = Math.max(0, Math.floor(box.x * k))
  const y = Math.max(0, Math.floor(box.y * k))
  const w = Math.min(canvas.width - x, Math.ceil(box.w * k))
  const h = Math.min(canvas.height - y, Math.ceil(box.h * k))
  if (w <= 0 || h <= 0) return fallback
  let data: Uint8ClampedArray
  try {
    data = canvas.getContext('2d')!.getImageData(x, y, w, h).data
  } catch {
    return fallback
  }
  const counts = new Map<number, number>()
  for (let i = 0; i < data.length; i += 4) {
    const key = ((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const bgKey = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0]
  const bg = [(bgKey >> 10) << 3, ((bgKey >> 5) & 31) << 3, (bgKey & 31) << 3].map((c) => c + 4)
  let best = 0
  let fg = [0, 0, 0]
  for (let i = 0; i < data.length; i += 4) {
    const d = Math.abs(data[i] - bg[0]) + Math.abs(data[i + 1] - bg[1]) + Math.abs(data[i + 2] - bg[2])
    if (d > best) {
      best = d
      fg = [data[i], data[i + 1], data[i + 2]]
    }
  }
  const hex = (c: number[]) => '#' + c.map((v) => Math.min(255, v).toString(16).padStart(2, '0')).join('')
  // Fundo quase branco vira branco puro.
  const bgHex = bg.every((c) => c > 240) ? '#ffffff' : hex(bg)
  return { fg: best > 120 ? hex(fg) : '#000000', bg: bgHex }
}

export interface DrawStyle {
  color: string
  width: number
  textSize: number
}

interface Props {
  viewport: PageViewport
  pageId: string
  annotations: Annotation[]
  tool: Tool
  style: DrawStyle
  selectedId: string | null
  onAdd: (ann: Annotation) => void
  onUpdate: (ann: Annotation) => void
  onSelect: (id: string | null) => void
  /** Pede o texto de uma nova caixa de texto ou nota. */
  onRequestText: (kind: 'text' | 'note', at: Pt, rot: number) => void
  onEdit: (ann: Annotation) => void
  onDelete: (id: string) => void
  /** Imagem escolhida, esperando o clique ou arraste que define onde ela fica. */
  pendingImage: PendingImage | null
  /** Carimbo escolhido para a ferramenta Carimbo. */
  stamp: { text: string; color: string }
  /** Área desenhada com a ferramenta Link: pede o destino. */
  onRequestLink: (draft: LinkAnnotation) => void
  /** Área desenhada com a ferramenta Recortar (cantos no espaço do PDF). */
  onCrop: (a: Pt, b: Pt) => void
  /** Texto da página, para encaixar destaques nas linhas. */
  loadTextBoxes: () => Promise<TextBox[]>
}

type Drag =
  | { kind: 'draw'; ann: Annotation }
  | { kind: 'move'; ann: Annotation; from: Pt; dx: number; dy: number }
  | { kind: 'resize'; ann: Annotation & { a: Pt; b: Pt }; fixed: Pt }
  | { kind: 'image'; start: [number, number]; end: [number, number] }

export function AnnotationLayer(props: Props) {
  const { viewport, pageId, annotations, tool, style, selectedId } = props
  const svgRef = useRef<SVGSVGElement>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [textBoxes, setTextBoxes] = useState<TextBox[] | null>(null)
  const [editor, setEditor] = useState<Editor | null>(null)
  const blocks = useMemo(() => (tool === 'edittext' && textBoxes ? buildBlocks(textBoxes) : []), [tool, textBoxes])
  const wrapRef = useRef<HTMLDivElement>(null)
  const { loadTextBoxes } = props

  useEffect(() => {
    if (NEEDS_TEXT.includes(tool) && !textBoxes) void loadTextBoxes().then(setTextBoxes)
  }, [tool, loadTextBoxes, textBoxes])

  function screenPoint(e: ReactPointerEvent | React.MouseEvent): [number, number] {
    const r = svgRef.current!.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top]
  }

  function fromScreen(p: [number, number]): Pt {
    return viewport.convertToPdfPoint(p[0], p[1]) as Pt
  }

  /** Caixa da imagem na tela, mantendo a proporção, a partir do arraste (ou de um clique). */
  function imageBox(start: [number, number], end: [number, number]): [Pt, Pt] {
    const img = props.pendingImage!
    let w = Math.abs(end[0] - start[0])
    if (w < 8) w = Math.min(200 * viewport.scale, img.width)
    const h = (w * img.height) / img.width
    return [fromScreen(start), fromScreen([start[0] + w, start[1] + h])]
  }

  /** Para destacar/sublinhar/riscar: encaixa o arraste nas linhas de texto, se houver. */
  function withSnap(ann: Annotation): Annotation {
    if (!TEXT_TOOLS.includes(ann.type as Tool) || !('b' in ann) || !textBoxes) return ann
    const lines = snapToText(textBoxes, ann.a, ann.b)
    if (lines.length === 0) return ann
    const xs = lines.flatMap(([p, q]) => [p[0], q[0]])
    const ys = lines.flatMap(([p, q]) => [p[1], q[1]])
    return {
      ...ann,
      lines,
      a: [Math.min(...xs), Math.min(...ys)],
      b: [Math.max(...xs), Math.max(...ys)],
    } as Annotation
  }

  function toPdf(e: ReactPointerEvent | React.MouseEvent): Pt {
    const r = svgRef.current!.getBoundingClientRect()
    const [x, y] = viewport.convertToPdfPoint(e.clientX - r.left, e.clientY - r.top) as [number, number]
    return [x, y]
  }

  function onPointerDown(e: ReactPointerEvent<SVGSVGElement>) {
    if (e.button !== 0) return
    const pt = toPdf(e)
    const hitId = (e.target as Element).closest('[data-ann]')?.getAttribute('data-ann') ?? null
    const handleId = (e.target as Element).getAttribute('data-handle')
    if (tool === 'select' && handleId) {
      const ann = annotations.find((a) => a.id === handleId)
      if (ann && isResizable(ann)) {
        // O canto fixo é o oposto ao puxador (canto superior esquerdo na tela).
        const r = screenBoxOf(ann, viewport)
        svgRef.current!.setPointerCapture(e.pointerId)
        setDrag({ kind: 'resize', ann, fixed: fromScreen([r.x, r.y]) })
      }
      return
    }
    if (tool === 'edittext') {
      e.preventDefault()
      const ann = hitId ? annotations.find((a) => a.id === hitId) : undefined
      if (ann?.type === 'textedit') {
        openBlock(blockOfEdit(ann), ann.text, ann, ann.color, ann.coverColor, ann.wrap)
        return
      }
      const idx = (e.target as Element).getAttribute('data-block')
      if (idx !== null) {
        const block = blocks[Number(idx)]
        const r = blockScreenBox(block)
        const { fg, bg } = sampleColors(wrapRef.current?.parentElement?.querySelector('canvas') ?? null, r)
        openBlock(block, block.text, undefined, fg, bg, block.lines.length > 1)
      }
      return
    }
    if (tool === 'image') {
      if (!props.pendingImage) return
      e.preventDefault()
      svgRef.current!.setPointerCapture(e.pointerId)
      const sp = screenPoint(e)
      setDrag({ kind: 'image', start: sp, end: sp })
      return
    }
    if (tool === 'select') {
      props.onSelect(hitId)
      const ann = hitId ? annotations.find((a) => a.id === hitId) : undefined
      if (ann) {
        svgRef.current!.setPointerCapture(e.pointerId)
        setDrag({ kind: 'move', ann, from: pt, dx: 0, dy: 0 })
      }
      return
    }
    // Texto e nota abrem a caixa de diálogo no clique (onClick), não aqui:
    // se abrisse no pointerdown, o clique cairia no fundo do diálogo e o fecharia.
    if (tool === 'text' || tool === 'note') return
    e.preventDefault()
    svgRef.current!.setPointerCapture(e.pointerId)
    const base = { id: newId('ann'), pageId, color: tool === 'whiteout' ? '#ffffff' : tool === 'redact' ? '#000000' : style.color }
    const ann: Annotation =
      tool === 'stamp'
        ? { ...base, type: 'stamp', a: pt, b: pt, text: props.stamp.text, color: props.stamp.color, rot: viewport.rotation }
        : tool === 'link'
          ? { ...base, type: 'link', a: pt, b: pt, color: '#1e63d6' }
          : tool === 'crop'
            ? { ...base, id: 'recorte', type: 'rect', a: pt, b: pt, width: 1, color: '#5b32d6' }
            : tool === 'ink'
              ? { ...base, type: 'ink', points: [pt], width: style.width }
              : tool === 'line' || tool === 'arrow'
                ? { ...base, type: tool, a: pt, b: pt, width: style.width }
                : { ...base, type: tool as BoxTool, a: pt, b: pt, width: style.width }
    setDrag({ kind: 'draw', ann })
  }

  function onPointerMove(e: ReactPointerEvent<SVGSVGElement>) {
    if (!drag) return
    const pt = toPdf(e)
    if (drag.kind === 'move') {
      setDrag({ ...drag, dx: pt[0] - drag.from[0], dy: pt[1] - drag.from[1] })
    } else if (drag.kind === 'resize') {
      setDrag({ ...drag, ann: { ...drag.ann, a: drag.fixed, b: pt } })
    } else if (drag.kind === 'image') {
      setDrag({ ...drag, end: screenPoint(e) })
    } else if (drag.ann.type === 'ink') {
      setDrag({ kind: 'draw', ann: { ...drag.ann, points: [...drag.ann.points, pt] } })
    } else if ('b' in drag.ann) {
      setDrag({ kind: 'draw', ann: { ...drag.ann, b: pt } })
    }
  }

  function onPointerUp() {
    if (!drag) return
    if (drag.kind === 'move') {
      if (Math.abs(drag.dx) > 0.5 || Math.abs(drag.dy) > 0.5) props.onUpdate(moveAnnotation(drag.ann, drag.dx, drag.dy))
    } else if (drag.kind === 'resize') {
      const r = boxOf(drag.ann.a, drag.ann.b)
      if (r.w > 2 && r.h > 2) props.onUpdate(drag.ann)
    } else if (drag.kind === 'image') {
      const [a, b] = imageBox(drag.start, drag.end)
      const img = props.pendingImage!
      props.onAdd({
        id: newId('ann'),
        pageId,
        color: '#000000',
        type: 'image',
        a,
        b,
        src: img.src,
        rot: viewport.rotation,
      })
    } else {
      const a = drag.ann
      const big = a.type === 'ink' ? a.points.length > 1 : 'b' in a && Math.hypot(a.a[0] - a.b[0], a.a[1] - a.b[1]) > 3
      if (a.type === 'stamp' && !big) {
        // Um clique põe o carimbo no tamanho padrão, centrado onde se clicou.
        const upright = viewport.rotation % 180 !== 0
        const w = Math.max(90, a.text.length * 11 + 34)
        const h = 40
        const [hw, hh] = upright ? [h / 2, w / 2] : [w / 2, h / 2]
        props.onAdd({ ...a, a: [a.a[0] - hw, a.a[1] - hh], b: [a.a[0] + hw, a.a[1] + hh] })
      } else if (tool === 'crop') {
        if ('b' in a) props.onCrop(a.a, big ? a.b : a.a)
      } else if (a.type === 'link') {
        if (big) props.onRequestLink(a)
      } else if (big) props.onAdd(withSnap(a))
    }
    setDrag(null)
  }

  const shown = annotations.map((a) =>
    drag?.kind === 'move' && drag.ann.id === a.id
      ? moveAnnotation(a, drag.dx, drag.dy)
      : drag?.kind === 'resize' && drag.ann.id === a.id
        ? drag.ann
        : a,
  )
  if (drag?.kind === 'draw') shown.push(withSnap(drag.ann))
  if (drag?.kind === 'image' && props.pendingImage) {
    const [a, b] = imageBox(drag.start, drag.end)
    shown.push({
      id: 'rascunho',
      pageId,
      color: '#000',
      type: 'image',
      a,
      b,
      src: props.pendingImage.src,
      rot: viewport.rotation,
    })
  }
  const found = tool === 'select' ? shown.find((a) => a.id === selectedId) : undefined
  const selected = found && isResizable(found) ? found : undefined
  const handle = selected ? screenBoxOf(selected, viewport) : null

  const editingId = editor?.existing?.id
  const visibleBlocks =
    tool === 'edittext'
      ? blocks.map((b, i) => ({ b, i })).filter(({ b }) => !annotations.some((a) => a.type === 'textedit' && insideCover(a, b)))
      : []

  return (
    <div ref={wrapRef} className={`ann-wrap tool-${tool}`}>
      <svg
        ref={svgRef}
        className={`ann-layer tool-${tool}`}
        width={viewport.width}
        height={viewport.height}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onClick={(e) => {
          if (tool === 'note') props.onRequestText(tool, toPdf(e), viewport.rotation)
          if (tool === 'text' && !editor) setEditor({ kind: 'text', anchor: screenPoint(e) as Pt, text: '' })
        }}
        onDoubleClick={(e) => {
          const id = (e.target as Element).closest('[data-ann]')?.getAttribute('data-ann')
          const ann = annotations.find((a) => a.id === id)
          if (ann?.type === 'text' && viewport.rotation === ann.rot) {
            const [x, y] = v(ann.at)
            const F = ann.size * viewport.scale
            setEditor({ kind: 'text', anchor: [x, y - 0.6 * F - BASELINE_FROM_CENTER.sans * F], existing: ann, text: ann.text })
          } else if (ann && (ann.type === 'text' || ann.type === 'note')) props.onEdit(ann)
        }}
      >
        {shown
          .filter((a) => a.id !== editingId)
          .map((a) => (
            <AnnotationShape key={a.id} ann={a} viewport={viewport} selected={a.id === selectedId} />
          ))}
        {visibleBlocks.map(({ b, i }) => {
          const r = blockScreenBox(b)
          return <rect key={i} className="text-block" data-block={i} x={r.x} y={r.y} width={r.w} height={r.h} />
        })}
        {handle && selected && (
          <rect
            className="resize-handle"
            data-handle={selected.id}
            x={handle.x + handle.w - 5}
            y={handle.y + handle.h - 5}
            width={10}
            height={10}
          />
        )}
      </svg>
      {editor && (
        <InlineTextEditor
          key={editor.kind === 'block' ? `b${editor.block.x},${editor.block.baseline}` : `t${editor.anchor.join(',')}`}
          value={editor.text}
          wrap={editor.kind === 'block' && editor.wrap}
          onChange={(text) => setEditor({ ...editor, text })}
          onCancel={() => setEditor(null)}
          onCommit={() => void commitEditor(editor)}
          style={editorStyle(editor)}
        />
      )}
    </div>
  )

  function v(p: Pt): Pt {
    return viewport.convertToViewportPoint(p[0], p[1]) as Pt
  }

  function blockScreenBox(b: TextBlock) {
    const [x1, y1] = v([b.x - 1, b.y1 + 1])
    const [x2, y2] = v([b.x + b.width + 1, b.y0 - 1])
    return { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) }
  }

  function openBlock(block: TextBlock, text: string, existing: TextEditAnnotation | undefined, fg: string, bg: string, wrap: boolean) {
    setEditor({ kind: 'block', block, existing, fg, bg, text, wrap })
  }

  function editorStyle(ed: Editor): CSSProperties {
    const s = viewport.scale
    if (ed.kind === 'text') {
      const F = (ed.existing?.size ?? style.textSize) * s
      return {
        left: ed.anchor[0],
        top: ed.anchor[1],
        minWidth: 120,
        fontSize: F,
        lineHeight: `${F * 1.2}px`,
        color: ed.existing?.color ?? style.color,
        background: 'rgba(255,255,255,0.7)',
        ...cssFontFor(SANS),
      }
    }
    const b = ed.block
    const F = b.size * s
    const L = (b.lines.length > 1 ? b.lineHeight : b.size * 1.2) * s
    const [x, baseY] = v([b.x, b.baseline])
    return {
      left: x,
      top: baseY - L / 2 - BASELINE_FROM_CENTER[b.font.family] * F,
      width: ed.wrap ? b.width * s + 2 : undefined,
      minWidth: b.width * s + 8,
      fontSize: F,
      lineHeight: `${L}px`,
      color: ed.fg,
      background: ed.bg,
      ...cssFontFor(b.font),
    }
  }

  async function commitEditor(ed: Editor) {
    setEditor(null)
    if (ed.kind === 'text') {
      const text = ed.text.replace(/\s+$/, '')
      if (ed.existing) {
        if (!text) props.onDelete(ed.existing.id)
        else if (text !== ed.existing.text) props.onUpdate({ ...ed.existing, text })
        return
      }
      if (!text) return
      const F = style.textSize * viewport.scale
      const at = fromScreen([ed.anchor[0], ed.anchor[1] + 0.6 * F + BASELINE_FROM_CENTER.sans * F])
      props.onAdd({ id: newId('ann'), pageId, type: 'text', color: style.color, at, text, size: style.textSize, rot: viewport.rotation })
      return
    }
    const b = ed.block
    const text = ed.text.replace(/\s+$/, '')
    if (!ed.existing && text === b.text) return
    if (ed.existing && text === ed.existing.text) return
    const font = await metricsFont(b.font)
    const measure = (t: string) => font.widthOfTextAtSize(safeText(font, t), b.size)
    const lines = text ? (ed.wrap ? wrapText(text, measure, b.width + 0.5) : text.split('\n')) : []
    const lineHeight = b.lines.length > 1 ? b.lineHeight : b.size * 1.2
    const ann: TextEditAnnotation = {
      id: ed.existing?.id ?? newId('ann'),
      pageId,
      type: 'textedit',
      color: ed.fg,
      coverColor: ed.bg,
      cover: ed.existing?.cover ?? [
        [b.x - 1, b.y0 - 1],
        [b.x + b.width + 1, b.y1 + 1],
      ],
      at: [b.x, b.baseline],
      width: b.width,
      wrap: ed.wrap,
      size: b.size,
      lineHeight,
      font: b.font,
      text,
      lines,
    }
    if (ed.existing) props.onUpdate(ann)
    else props.onAdd(ann)
  }
}

/** Reconstrói o bloco de texto a partir de uma edição já feita, para editar de novo. */
function blockOfEdit(a: TextEditAnnotation): TextBlock {
  const [p, q] = a.cover
  return {
    text: a.text,
    lines: a.lines.length > 1 ? a.lines : [a.text],
    x: a.at[0],
    baseline: a.at[1],
    width: a.width,
    y0: Math.min(p[1], q[1]) + 1,
    y1: Math.max(p[1], q[1]) - 1,
    size: a.size,
    lineHeight: a.lineHeight,
    font: a.font,
  }
}

function insideCover(a: TextEditAnnotation, b: TextBlock): boolean {
  const cx = b.x + b.width / 2
  const cy = (b.y0 + b.y1) / 2
  const [p, q] = a.cover
  return cx >= Math.min(p[0], q[0]) && cx <= Math.max(p[0], q[0]) && cy >= Math.min(p[1], q[1]) && cy <= Math.max(p[1], q[1])
}

type BoxTool = 'highlight' | 'underline' | 'strike' | 'rect' | 'ellipse' | 'whiteout' | 'redact'

function screenBoxOf(ann: Annotation & { a: Pt; b: Pt }, viewport: PageViewport) {
  const [x1, y1] = viewport.convertToViewportPoint(ann.a[0], ann.a[1]) as Pt
  const [x2, y2] = viewport.convertToViewportPoint(ann.b[0], ann.b[1]) as Pt
  return { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x1 - x2), h: Math.abs(y1 - y2) }
}

function AnnotationShape({ ann, viewport, selected }: { ann: Annotation; viewport: PageViewport; selected: boolean }) {
  const v = (p: Pt): Pt => viewport.convertToViewportPoint(p[0], p[1]) as Pt
  const s = viewport.scale
  const common = { 'data-ann': ann.id, className: selected ? 'ann selected' : 'ann' }

  function screenBox(a: Pt, b: Pt) {
    const [x1, y1] = v(a)
    const [x2, y2] = v(b)
    return { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x1 - x2), h: Math.abs(y1 - y2) }
  }

  switch (ann.type) {
    case 'highlight':
      return (
        <g {...common} style={{ mixBlendMode: 'multiply' }}>
          {(ann.lines ?? [[ann.a, ann.b]]).map(([a, b], i) => {
            const r = screenBox(a, b)
            return <rect key={i} x={r.x} y={r.y} width={r.w} height={r.h} fill={ann.color} opacity={0.4} />
          })}
        </g>
      )
    case 'underline':
    case 'strike':
      return (
        <g {...common}>
          {(ann.lines ?? [[ann.a, ann.b]]).map(([a, b], i) => {
            const box = boxOf(a, b)
            const y = ann.type === 'underline' ? box.y + box.h * 0.12 : box.y + box.h * 0.45
            const p = v([box.x, y])
            const q = v([box.x + box.w, y])
            const r = screenBox(a, b)
            return (
              <g key={i}>
                <rect x={r.x} y={r.y} width={r.w} height={r.h} fill="transparent" />
                <line x1={p[0]} y1={p[1]} x2={q[0]} y2={q[1]} stroke={ann.color} strokeWidth={ann.width * s} />
              </g>
            )
          })}
        </g>
      )
    case 'whiteout': {
      const r = screenBox(ann.a, ann.b)
      return (
        <rect
          {...common}
          x={r.x}
          y={r.y}
          width={r.w}
          height={r.h}
          fill={ann.color}
          stroke="#c8ccd4"
          strokeDasharray="4 3"
          strokeWidth={selected ? 0 : 1}
        />
      )
    }
    case 'stamp': {
      const r = screenBox(ann.a, ann.b)
      const upright = viewport.rotation % 180 !== 0
      const w = upright ? r.h : r.w
      const h = upright ? r.w : r.h
      const { size, border } = stampLayout(w / s, h / s, ann.text.length * 0.66)
      const angle = (((ann.rot - viewport.rotation) % 360) + 360) % 360
      const cx = r.x + r.w / 2
      const cy = r.y + r.h / 2
      return (
        <g {...common} opacity={0.85}>
          <rect
            x={r.x + (border * s) / 2}
            y={r.y + (border * s) / 2}
            width={Math.max(0, r.w - border * s)}
            height={Math.max(0, r.h - border * s)}
            fill="transparent"
            stroke={ann.color}
            strokeWidth={border * s}
          />
          <text
            x={cx}
            y={cy}
            fill={ann.color}
            fontFamily="Helvetica, Arial, sans-serif"
            fontWeight="bold"
            fontSize={size * s}
            textAnchor="middle"
            dominantBaseline="central"
            transform={`rotate(${-angle} ${cx} ${cy})`}
          >
            {ann.text}
          </text>
        </g>
      )
    }
    case 'link': {
      const r = screenBox(ann.a, ann.b)
      return (
        <g {...common}>
          <title>{ann.url ? `Link: ${ann.url}` : 'Link para outra página'}</title>
          <rect
            x={r.x}
            y={r.y}
            width={r.w}
            height={r.h}
            fill="#1e63d6"
            fillOpacity={0.08}
            stroke="#1e63d6"
            strokeDasharray="5 3"
            strokeWidth={1.2}
          />
        </g>
      )
    }
    case 'redact': {
      const r = screenBox(ann.a, ann.b)
      return (
        <g {...common}>
          <title>Tarja: ao salvar, o que está aqui é apagado do arquivo</title>
          <rect x={r.x} y={r.y} width={r.w} height={r.h} fill="#000" fillOpacity={0.82} stroke="#e53935" strokeWidth={1.5} />
        </g>
      )
    }
    case 'image': {
      const r = screenBox(ann.a, ann.b)
      const angle = (((viewport.rotation - ann.rot) % 360) + 360) % 360
      const swap = angle === 90 || angle === 270
      const w = swap ? r.h : r.w
      const h = swap ? r.w : r.h
      const cx = r.x + r.w / 2
      const cy = r.y + r.h / 2
      return (
        <g {...common}>
          <rect x={r.x} y={r.y} width={r.w} height={r.h} fill="transparent" />
          <image
            href={ann.src}
            x={cx - w / 2}
            y={cy - h / 2}
            width={w}
            height={h}
            preserveAspectRatio="none"
            transform={`rotate(${angle} ${cx} ${cy})`}
          />
        </g>
      )
    }
    case 'rect': {
      const r = screenBox(ann.a, ann.b)
      return <rect {...common} x={r.x} y={r.y} width={r.w} height={r.h} fill="none" stroke={ann.color} strokeWidth={ann.width * s} />
    }
    case 'ellipse': {
      const r = screenBox(ann.a, ann.b)
      return (
        <ellipse
          {...common}
          cx={r.x + r.w / 2}
          cy={r.y + r.h / 2}
          rx={r.w / 2}
          ry={r.h / 2}
          fill="none"
          stroke={ann.color}
          strokeWidth={ann.width * s}
        />
      )
    }
    case 'line':
    case 'arrow': {
      const p = v(ann.a)
      const q = v(ann.b)
      const head = ann.type === 'arrow' ? arrowHead(ann.a, ann.b, 6 + ann.width * 3).map(v) : []
      return (
        <g {...common} stroke={ann.color} strokeWidth={ann.width * s} strokeLinecap="round">
          <line x1={p[0]} y1={p[1]} x2={q[0]} y2={q[1]} />
          {head.map((h, i) => (
            <line key={i} x1={q[0]} y1={q[1]} x2={h[0]} y2={h[1]} />
          ))}
        </g>
      )
    }
    case 'ink':
      return (
        <polyline
          {...common}
          points={ann.points.map((p) => v(p).join(',')).join(' ')}
          fill="none"
          stroke={ann.color}
          strokeWidth={ann.width * s}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )
    case 'text': {
      const [x, y] = v(ann.at)
      const angle = viewport.rotation - ann.rot
      return (
        <text
          {...common}
          transform={`translate(${x} ${y}) rotate(${angle})`}
          fill={ann.color}
          fontSize={ann.size * s}
          fontFamily="Helvetica, Arial, sans-serif"
        >
          {ann.text.split('\n').map((line, i) => (
            <tspan key={i} x={0} dy={i === 0 ? 0 : ann.size * s * TEXT_LINE_HEIGHT}>
              {line || ' '}
            </tspan>
          ))}
        </text>
      )
    }
    case 'textedit': {
      const [p, q] = ann.cover
      const [x1, y1] = v(p)
      const [x2, y2] = v(q)
      const css = cssFontFor(ann.font)
      return (
        <g {...common}>
          <rect x={Math.min(x1, x2)} y={Math.min(y1, y2)} width={Math.abs(x2 - x1)} height={Math.abs(y2 - y1)} fill={ann.coverColor} />
          {ann.lines.map((line, i) => {
            const [x, y] = v([ann.at[0], ann.at[1] - i * ann.lineHeight])
            return (
              <text
                key={i}
                transform={`translate(${x} ${y}) rotate(${viewport.rotation})`}
                fill={ann.color}
                fontSize={ann.size * s}
                fontFamily={css.fontFamily}
                fontWeight={css.fontWeight}
                fontStyle={css.fontStyle}
                style={{ whiteSpace: 'pre' }}
              >
                {line}
              </text>
            )
          })}
        </g>
      )
    }
    case 'note': {
      const [x1, y1] = v(ann.at)
      const [x2, y2] = v([ann.at[0] + NOTE_SIZE, ann.at[1] - NOTE_SIZE])
      const x = Math.min(x1, x2)
      const y = Math.min(y1, y2)
      const w = Math.abs(x2 - x1)
      return (
        <g {...common}>
          <title>{ann.text}</title>
          <rect x={x} y={y} width={w} height={w} rx={w * 0.15} fill={ann.color} stroke="#5d4a00" strokeWidth={1} />
          {[0.3, 0.5, 0.7].map((f) => (
            <line key={f} x1={x + w * 0.22} x2={x + w * 0.78} y1={y + w * f} y2={y + w * f} stroke="#5d4a00" strokeWidth={1} />
          ))}
        </g>
      )
    }
  }
}
