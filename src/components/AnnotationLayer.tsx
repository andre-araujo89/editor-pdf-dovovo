import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import {
  arrowHead,
  boxOf,
  isResizable,
  moveAnnotation,
  NOTE_SIZE,
  TEXT_LINE_HEIGHT,
  type Annotation,
  type Pt,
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
  /** Imagem escolhida, esperando o clique ou arraste que define onde ela fica. */
  pendingImage: PendingImage | null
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
  const { loadTextBoxes } = props

  useEffect(() => {
    if (TEXT_TOOLS.includes(tool) && !textBoxes) void loadTextBoxes().then(setTextBoxes)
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
    if (!TEXT_TOOLS.includes(ann.type) || !('b' in ann) || !textBoxes) return ann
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
    const base = { id: newId('ann'), pageId, color: tool === 'whiteout' ? '#ffffff' : style.color }
    const ann: Annotation =
      tool === 'ink'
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
      if (big) props.onAdd(withSnap(a))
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

  return (
    <svg
      ref={svgRef}
      className={`ann-layer tool-${tool}`}
      width={viewport.width}
      height={viewport.height}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onClick={(e) => {
        if (tool === 'text' || tool === 'note') props.onRequestText(tool, toPdf(e), viewport.rotation)
      }}
      onDoubleClick={(e) => {
        const id = (e.target as Element).closest('[data-ann]')?.getAttribute('data-ann')
        const ann = annotations.find((a) => a.id === id)
        if (ann && (ann.type === 'text' || ann.type === 'note')) props.onEdit(ann)
      }}
    >
      {shown.map((a) => (
        <AnnotationShape key={a.id} ann={a} viewport={viewport} selected={a.id === selectedId} />
      ))}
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
  )
}

type BoxTool = 'highlight' | 'underline' | 'strike' | 'rect' | 'ellipse' | 'whiteout'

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
