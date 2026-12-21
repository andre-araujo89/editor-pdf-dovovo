import { DECOR_MARGIN, decorLines, type Decor } from '../lib/decor'
import type { PageViewport } from '../lib/pdfjs'

/** Mostra na tela, por cima da página, como vão ficar cabeçalho, rodapé, números e marca d'água. */
export function DecorPreview({ viewport, decor, index, total }: { viewport: PageViewport; decor: Decor; index: number; total: number }) {
  const s = viewport.scale
  const W = viewport.width
  const H = viewport.height
  const fs = decor.size * s
  const m = DECOR_MARGIN * s
  return (
    <svg className="decor-preview" width={W} height={H} aria-hidden="true">
      {decorLines(decor, index, total).map((l, i) => (
        <text
          key={i}
          x={l.align === 'left' ? m : l.align === 'right' ? W - m : W / 2}
          y={l.where === 'top' ? m + fs * 0.8 : H - m - l.row * fs * 1.4}
          fontSize={fs}
          textAnchor={l.align === 'left' ? 'start' : l.align === 'right' ? 'end' : 'middle'}
          fontFamily="Helvetica, Arial, sans-serif"
          fill="#404040"
        >
          {l.text}
        </text>
      ))}
      {decor.watermark.trim() && (
        <text
          x={W / 2}
          y={H / 2}
          textAnchor="middle"
          dominantBaseline="central"
          fontFamily="Helvetica, Arial, sans-serif"
          fontWeight="bold"
          fontSize={Math.min(120 * s, (Math.hypot(W, H) * 0.7) / Math.max(1, decor.watermark.trim().length * 0.62))}
          fill="#8c8c99"
          fillOpacity={0.25}
          transform={`rotate(${(-Math.atan2(H, W) * 180) / Math.PI} ${W / 2} ${H / 2})`}
        >
          {decor.watermark.trim()}
        </text>
      )}
    </svg>
  )
}
