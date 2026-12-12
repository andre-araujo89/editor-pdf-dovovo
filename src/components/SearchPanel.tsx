import { useEffect, useRef, useState } from 'react'
import type { PageItem } from '../lib/document'
import { pageText, type PdfDoc } from '../lib/pdfjs'

interface Hit {
  pageIndex: number
  snippet: string
}

interface Props {
  pages: PageItem[]
  docs: ReadonlyMap<string, PdfDoc>
  onGo: (pageIndex: number) => void
  onClose: () => void
}

function normalize(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
}

export function SearchPanel({ pages, docs, onGo, onClose }: Props) {
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<Hit[] | null>(null)
  const [busy, setBusy] = useState(false)
  const cache = useRef(new Map<string, string>())
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => inputRef.current?.focus(), [])

  async function run() {
    const q = normalize(query.trim())
    if (!q) return
    setBusy(true)
    const found: Hit[] = []
    for (let i = 0; i < pages.length; i++) {
      const p = pages[i]
      const key = `${p.sourceId}:${p.sourceIndex}`
      let text = cache.current.get(key)
      if (text === undefined) {
        const doc = docs.get(p.sourceId)
        text = doc ? await pageText(doc, p.sourceIndex) : ''
        cache.current.set(key, text)
      }
      const norm = normalize(text)
      let at = norm.indexOf(q)
      while (at !== -1) {
        const start = Math.max(0, at - 30)
        found.push({
          pageIndex: i,
          snippet: (start > 0 ? '…' : '') + text.slice(start, at + q.length + 30).replace(/\s+/g, ' ') + '…',
        })
        at = norm.indexOf(q, at + q.length)
      }
    }
    setHits(found)
    setBusy(false)
  }

  return (
    <div className="search">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void run()
        }}
      >
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar no documento"
          aria-label="Buscar"
        />
        <button type="submit" disabled={busy}>
          Buscar
        </button>
        <button type="button" onClick={onClose} aria-label="Fechar busca">
          ✕
        </button>
      </form>
      {busy && <p className="muted">Buscando…</p>}
      {hits && !busy && (
        <>
          <p className="muted">{hits.length === 0 ? 'Nada encontrado.' : `${hits.length} resultado(s)`}</p>
          <ul>
            {hits.map((h, i) => (
              <li key={i}>
                <button onClick={() => onGo(h.pageIndex)}>
                  <strong>Pág. {h.pageIndex + 1}</strong> {h.snippet}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
