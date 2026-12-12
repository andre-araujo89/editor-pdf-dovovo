import { useEffect, useRef, useState } from 'react'
import type { PdfDoc, RenderTask } from '../lib/pdfjs'

interface Props {
  doc: PdfDoc
  sourceIndex: number
  rotation: number
  /** Escala de desenho (1 = 72 dpi). */
  scale: number
  /** Se informado, reduz a escala para a página caber nesta largura e altura (em px). */
  fitBox?: number
  className?: string
}

function fit(base: { width: number; height: number }, scale: number, fitBox?: number): number {
  if (!fitBox) return scale
  return Math.min(scale, fitBox / base.width, fitBox / base.height)
}

/** Desenha uma página do PDF num canvas, só quando ela fica visível na tela. */
export function PageCanvas({ doc, sourceIndex, rotation, scale, fitBox, className }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)

  // Tamanho da página (rápido, sem desenhar) para reservar o espaço.
  useEffect(() => {
    let cancelled = false
    void doc.getPage(sourceIndex + 1).then((page) => {
      if (cancelled) return
      const rot = (page.rotate + rotation) % 360
      const vp = page.getViewport({ scale: fit(page.getViewport({ scale: 1, rotation: rot }), scale, fitBox), rotation: rot })
      setSize({ w: vp.width, h: vp.height })
    })
    return () => {
      cancelled = true
    }
  }, [doc, sourceIndex, rotation, scale, fitBox])

  useEffect(() => {
    const el = boxRef.current
    if (!el) return
    const obs = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { rootMargin: '400px' })
    obs.observe(el)
    return () => obs.disconnect()
  }, [])

  useEffect(() => {
    if (!visible) return
    let task: RenderTask | null = null
    let cancelled = false
    void doc.getPage(sourceIndex + 1).then((page) => {
      const canvas = canvasRef.current
      if (cancelled || !canvas) return
      const ratio = window.devicePixelRatio || 1
      const rot = (page.rotate + rotation) % 360
      const s = fit(page.getViewport({ scale: 1, rotation: rot }), scale, fitBox)
      const vp = page.getViewport({ scale: s * ratio, rotation: rot })
      canvas.width = Math.floor(vp.width)
      canvas.height = Math.floor(vp.height)
      task = page.render({ canvas, viewport: vp })
      task.promise.catch(() => undefined)
    })
    return () => {
      cancelled = true
      task?.cancel()
    }
  }, [doc, sourceIndex, rotation, scale, fitBox, visible])

  return (
    <div
      ref={boxRef}
      className={className}
      style={size ? { width: size.w, height: size.h } : { width: 200 * scale, height: 260 * scale }}
    >
      <canvas ref={canvasRef} style={{ width: '100%', height: '100%', display: 'block' }} />
    </div>
  )
}
