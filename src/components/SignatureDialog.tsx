import { useEffect, useRef, useState } from 'react'
import type { PendingImage } from './AnnotationLayer'
import { loadImageFile } from '../lib/images'

const STORAGE_KEY = 'editor-pdf:assinaturas'
const MAX_SAVED = 6
const INK = '#1a237e'
const SCRIPT_FONTS = ['"Segoe Script"', '"Brush Script MT"', '"Lucida Handwriting"', '"Apple Chancery"', 'cursive']

type Tab = 'draw' | 'type' | 'image'

function loadSavedSignatures(): PendingImage[] {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]') as PendingImage[]
    return Array.isArray(raw) ? raw.filter((s) => typeof s?.src === 'string') : []
  } catch {
    return []
  }
}

function saveSignatures(list: PendingImage[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, MAX_SAVED)))
  } catch {
    // Sem espaço ou armazenamento bloqueado: a assinatura só não fica guardada.
  }
}

/** Recorta as bordas transparentes de um canvas e devolve a imagem em PNG. */
function trimCanvas(canvas: HTMLCanvasElement): PendingImage | null {
  const ctx = canvas.getContext('2d')!
  const { width, height } = canvas
  const data = ctx.getImageData(0, 0, width, height).data
  let x0 = width
  let y0 = height
  let x1 = -1
  let y1 = -1
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 8) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
    }
  }
  if (x1 < 0) return null
  const pad = 6
  x0 = Math.max(0, x0 - pad)
  y0 = Math.max(0, y0 - pad)
  x1 = Math.min(width - 1, x1 + pad)
  y1 = Math.min(height - 1, y1 + pad)
  const out = document.createElement('canvas')
  out.width = x1 - x0 + 1
  out.height = y1 - y0 + 1
  out.getContext('2d')!.drawImage(canvas, x0, y0, out.width, out.height, 0, 0, out.width, out.height)
  // Tamanho de exibição pela metade: o canvas é desenhado em resolução dobrada.
  return { src: out.toDataURL('image/png'), width: out.width / 2, height: out.height / 2 }
}

interface Props {
  onConfirm: (sig: PendingImage) => void
  onCancel: () => void
}

/** Cria ou escolhe uma assinatura: desenhada, digitada ou a partir de uma imagem. */
export function SignatureDialog({ onConfirm, onCancel }: Props) {
  const [tab, setTab] = useState<Tab>('draw')
  const [saved, setSaved] = useState<PendingImage[]>(loadSavedSignatures)
  const [name, setName] = useState('')
  const [remember, setRemember] = useState(true)
  const [image, setImage] = useState<PendingImage | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [hasInk, setHasInk] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const drawing = useRef<{ x: number; y: number } | null>(null)

  useEffect(() => {
    const c = canvasRef.current
    if (!c) return
    const ctx = c.getContext('2d')!
    ctx.clearRect(0, 0, c.width, c.height)
    setHasInk(false)
  }, [tab])

  function pos(e: React.PointerEvent<HTMLCanvasElement>) {
    const r = e.currentTarget.getBoundingClientRect()
    return { x: ((e.clientX - r.left) / r.width) * e.currentTarget.width, y: ((e.clientY - r.top) / r.height) * e.currentTarget.height }
  }

  function typedSignature(): PendingImage | null {
    const text = name.trim()
    if (!text) return null
    const c = document.createElement('canvas')
    c.width = 1200
    c.height = 300
    const ctx = c.getContext('2d')!
    ctx.fillStyle = INK
    ctx.font = `120px ${SCRIPT_FONTS.join(', ')}`
    ctx.textBaseline = 'middle'
    ctx.fillText(text, 20, 150, 1160)
    return trimCanvas(c)
  }

  function confirm() {
    let sig: PendingImage | null = null
    if (tab === 'draw') sig = canvasRef.current ? trimCanvas(canvasRef.current) : null
    if (tab === 'type') sig = typedSignature()
    if (tab === 'image') sig = image
    if (!sig) {
      setError(tab === 'draw' ? 'Desenhe sua assinatura no quadro.' : tab === 'type' ? 'Digite seu nome.' : 'Escolha uma imagem.')
      return
    }
    if (remember) saveSignatures([sig, ...saved.filter((s) => s.src !== sig.src)])
    onConfirm(sig)
  }

  return (
    <div className="backdrop" onClick={onCancel}>
      <div className="dialog signature" role="dialog" aria-label="Assinatura" onClick={(e) => e.stopPropagation()}>
        <h2>Assinar</h2>
        {saved.length > 0 && (
          <>
            <p>Usar uma assinatura guardada:</p>
            <div className="saved-signatures">
              {saved.map((s, i) => (
                <div key={i} className="saved-signature">
                  <button onClick={() => onConfirm(s)} aria-label={`Usar assinatura ${i + 1}`}>
                    <img src={s.src} alt="" />
                  </button>
                  <button
                    className="remove"
                    aria-label={`Apagar assinatura ${i + 1}`}
                    onClick={() => {
                      const next = saved.filter((_, k) => k !== i)
                      saveSignatures(next)
                      setSaved(next)
                    }}
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
            <p>Ou crie uma nova:</p>
          </>
        )}
        <div className="segmented" role="tablist">
          {(
            [
              ['draw', 'Desenhar'],
              ['type', 'Digitar'],
              ['image', 'Imagem'],
            ] as const
          ).map(([t, label]) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              className={tab === t ? 'active' : ''}
              onClick={() => {
                setTab(t)
                setError(null)
              }}
            >
              {label}
            </button>
          ))}
        </div>
        {tab === 'draw' && (
          <div className="sig-pad">
            <canvas
              ref={canvasRef}
              width={1000}
              height={320}
              aria-label="Quadro de assinatura"
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId)
                drawing.current = pos(e)
              }}
              onPointerMove={(e) => {
                if (!drawing.current) return
                const p = pos(e)
                const ctx = e.currentTarget.getContext('2d')!
                ctx.strokeStyle = INK
                ctx.lineWidth = 5
                ctx.lineCap = 'round'
                ctx.lineJoin = 'round'
                ctx.beginPath()
                ctx.moveTo(drawing.current.x, drawing.current.y)
                ctx.lineTo(p.x, p.y)
                ctx.stroke()
                drawing.current = p
                if (!hasInk) setHasInk(true)
              }}
              onPointerUp={() => (drawing.current = null)}
            />
            <button
              className="clear"
              disabled={!hasInk}
              onClick={() => {
                const c = canvasRef.current!
                c.getContext('2d')!.clearRect(0, 0, c.width, c.height)
                setHasInk(false)
              }}
            >
              Limpar
            </button>
          </div>
        )}
        {tab === 'type' && (
          <>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Seu nome" aria-label="Nome" autoFocus />
            <div className="sig-preview" style={{ fontFamily: SCRIPT_FONTS.join(', '), color: INK }}>
              {name || ' '}
            </div>
          </>
        )}
        {tab === 'image' && (
          <>
            <input
              type="file"
              accept="image/*"
              aria-label="Imagem da assinatura"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f)
                  loadImageFile(f)
                    .then(setImage)
                    .catch(() => setError('Não foi possível abrir a imagem.'))
              }}
            />
            {image && <img className="sig-image" src={image.src} alt="Pré-visualização" />}
            <p className="muted">Dica: use uma imagem com fundo transparente (PNG).</p>
          </>
        )}
        <label className="check">
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Guardar neste computador para usar de
          novo
        </label>
        {error && <p className="error">{error}</p>}
        <p className="muted">Esta é uma assinatura visual (imagem). Ela não é uma assinatura digital com certificado.</p>
        <div className="dialog-actions">
          <button onClick={onCancel}>Cancelar</button>
          <button className="primary" onClick={confirm}>
            Colocar no documento
          </button>
        </div>
      </div>
    </div>
  )
}
