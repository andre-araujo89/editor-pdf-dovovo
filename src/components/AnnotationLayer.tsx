import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import {
  arrowHead,
  moveAnnotation,
  NOTE_SIZE,
  TEXT_LINE_HEIGHT,
  type Annotation,
  type Pt,
  type Tool,
} from '../lib/annotations'
import { newId } from '../lib/document'
import type { PageViewport } from '../lib/pdfjs'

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
}

type Drag =
  | { kind: 'draw'; ann: Annotation }
  | { kind: 'move'; ann: Annotation; from: Pt; dx: number; dy: number }


export function AnnotationLayer(props: Props) {
  const { viewport, pageId, annotations, tool, style, selectedId } = props
  const svgRef = useRef<SVGSVGElement>(null)
  const [drag, setDrag] = useState<Drag | null>(null)

  function toPdf(e: ReactPointerEvent | React.MouseEvent): Pt {
    const r = svgRef.current!.getBoundingClientRect()
    const [x, y] = viewport.convertToPdfPoint(e.clientX - r.left, e.clientY - r.top) as [number, number]
    return [x, y]
  }

  function onPointerDown(e: ReactPointerEvent<SVGSVGElement>) {
    if (e.button !== 0) return
    const pt = toPdf(e)
    const hitId = (e.target as Element).closest('[data-ann]')?.getAttribute('data-ann') ?? null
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
    const base = { id: newId('ann'), pageId, color: style.color }
    const ann: Annotation =
      tool === 'ink'
        ? { ...base, type: 'ink', points: [pt], width: style.width }
        : tool === 'line' || tool === 'arrow'
          ? { ...base, type: tool, a: pt, b: pt, width: style.width }
          : { ...base, type: tool, a: pt, b: pt, width: style.width }
    setDrag({ kind: 'draw', ann })
  }

  function onPointerMove(e: ReactPointerEvent<SVGSVGElement>) {
    if (!drag) return
    const pt = toPdf(e)
    if (drag.kind === 'move') {
      setDrag({ ...drag, dx: pt[0] - drag.from[0], dy: pt[1] - drag.from[1] })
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
    } else {
      const a = drag.ann
      const big =
        a.type === 'ink'
          ? a.points.length > 1
          : 'b' in a && Math.hypot(a.a[0] - a.b[0], a.a[1] - a.b[1]) > 3
      if (big) props.onAdd(a)
    }
    setDrag(null)
  }

  const shown = annotations.map((a) => (drag?.kind === 'move' && drag.ann.id === a.id ? moveAnnotation(a, drag.dx, drag.dy) : a))
  if (drag?.kind === 'draw') shown.push(drag.ann)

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
    </svg>
  )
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
    case 'highlight': {
      const r = screenBox(ann.a, ann.b)
      return <rect {...common} x={r.x} y={r.y} width={r.w} height={r.h} fill={ann.color} opacity={0.4} style={{ mixBlendMode: 'multiply' }} />
    }
    case 'underline':
    case 'strike': {
      const x1 = Math.min(ann.a[0], ann.b[0])
      const x2 = Math.max(ann.a[0], ann.b[0])
      const y1 = Math.min(ann.a[1], ann.b[1])
      const y = ann.type === 'underline' ? y1 : (ann.a[1] + ann.b[1]) / 2
      const p = v([x1, y])
      const q = v([x2, y])
      const r = screenBox(ann.a, ann.b)
      return (
        <g {...common}>
          <rect x={r.x} y={r.y} width={r.w} height={r.h} fill="transparent" />
          <line x1={p[0]} y1={p[1]} x2={q[0]} y2={q[1]} stroke={ann.color} strokeWidth={ann.width * s} />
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
        <ellipse {...common} cx={r.x + r.w / 2} cy={r.y + r.h / 2} rx={r.w / 2} ry={r.h / 2} fill="none" stroke={ann.color} strokeWidth={ann.width * s} />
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
