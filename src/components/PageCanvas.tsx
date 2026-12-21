import { useEffect, useRef, useState, type ReactNode } from 'react'
import { viewportFor, type Crop, type PageViewport, type PdfDoc, type RenderTask } from '../lib/pdfjs'

interface Props {
  doc: PdfDoc
  sourceIndex: number
  rotation: number
  /** Área recortada (só ela aparece). */
  crop?: Crop
  /** Escala de desenho (1 = 72 dpi). */
  scale: number
  /** Se informado, reduz a escala para a página caber nesta largura e altura (em px). */
  fitBox?: number
  className?: string
  /** Camada desenhada por cima da página, recebendo o viewport em pixels de tela. */
  children?: (viewport: PageViewport) => ReactNode
}

function fit(base: { width: number; height: number }, scale: number, fitBox?: number): number {
  if (!fitBox) return scale
  return Math.min(scale, fitBox / base.width, fitBox / base.height)
}

/** Desenha uma página do PDF num canvas, só quando ela fica visível na tela. */
export function PageCanvas({ doc, sourceIndex, rotation, crop, scale, fitBox, className, children }: Props) {
  const cropKey = crop?.join(',')
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)
  const [viewport, setViewport] = useState<PageViewport | null>(null)

  // Tamanho da página (rápido, sem desenhar) para reservar o espaço.
  useEffect(() => {
    let cancelled = false
    void doc.getPage(sourceIndex + 1).then((page) => {
      if (cancelled) return
      const rot = (page.rotate + rotation) % 360
      const vp = viewportFor(page, fit(viewportFor(page, 1, rot, crop), scale, fitBox), rot, crop)
      setViewport(vp)
    })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, sourceIndex, rotation, scale, fitBox, cropKey])

  useEffect(() => {
    const el = boxRef.current
    if (!el) return
    const obs = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), {
      rootMargin: '400px',
    })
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
      const s = fit(viewportFor(page, 1, rot, crop), scale, fitBox)
      const vp = viewportFor(page, s * ratio, rot, crop)
      canvas.width = Math.floor(vp.width)
      canvas.height = Math.floor(vp.height)
      task = page.render({ canvas, viewport: vp })
      task.promise.catch(() => undefined)
    })
    return () => {
      cancelled = true
      task?.cancel()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, sourceIndex, rotation, scale, fitBox, visible, cropKey])

  return (
    <div
      ref={boxRef}
      className={className}
      style={{
        position: 'relative',
        ...(viewport ? { width: viewport.width, height: viewport.height } : { width: 200 * scale, height: 260 * scale }),
      }}
    >
      <canvas ref={canvasRef} style={{ width: '100%', height: '100%', display: 'block' }} />
      {viewport && children?.(viewport)}
    </div>
  )
}
