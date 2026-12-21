import { useState } from 'react'
import type { PageItem } from '../lib/document'
import type { PdfDoc } from '../lib/pdfjs'
import { PageCanvas } from './PageCanvas'

interface Props {
  pages: PageItem[]
  docs: ReadonlyMap<string, PdfDoc>
  selected: ReadonlySet<string>
  current: number
  onSelect: (id: string, mode: 'single' | 'toggle' | 'range') => void
  onOpen: (index: number) => void
  onMove: (from: number, to: number) => void
}

export function Thumbnails({ pages, docs, selected, current, onSelect, onOpen, onMove }: Props) {
  const [dragFrom, setDragFrom] = useState<number | null>(null)
  const [dropAt, setDropAt] = useState<number | null>(null)

  return (
    <div className="thumbs" role="listbox" aria-label="Páginas" aria-multiselectable>
      {pages.map((p, i) => {
        const doc = docs.get(p.sourceId)
        const classes = ['thumb']
        if (selected.has(p.id)) classes.push('selected')
        if (i === current) classes.push('current')
        if (dropAt === i && dragFrom !== null && dragFrom !== i) classes.push(dragFrom < i ? 'drop-after' : 'drop-before')
        return (
          <div
            key={p.id}
            className={classes.join(' ')}
            role="option"
            aria-selected={selected.has(p.id)}
            draggable
            onDragStart={(e) => {
              setDragFrom(i)
              e.dataTransfer.effectAllowed = 'move'
              e.dataTransfer.setData('text/x-page', String(i))
            }}
            onDragOver={(e) => {
              if (dragFrom === null) return
              e.preventDefault()
              setDropAt(i)
            }}
            onDrop={(e) => {
              if (dragFrom === null) return
              e.preventDefault()
              e.stopPropagation()
              onMove(dragFrom, i)
              setDragFrom(null)
              setDropAt(null)
            }}
            onDragEnd={() => {
              setDragFrom(null)
              setDropAt(null)
            }}
            onClick={(e) => {
              onSelect(p.id, e.shiftKey ? 'range' : e.ctrlKey || e.metaKey ? 'toggle' : 'single')
              onOpen(i)
            }}
          >
            {doc && (
              <PageCanvas
                doc={doc}
                sourceIndex={p.sourceIndex}
                rotation={p.rotation}
                crop={p.crop}
                scale={1}
                fitBox={120}
                className="thumb-canvas"
              />
            )}
            <span className="thumb-num">{i + 1}</span>
          </div>
        )
      })}
    </div>
  )
}
