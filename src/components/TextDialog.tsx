import { useEffect, useRef, useState } from 'react'

interface Props {
  title: string
  initial: string
  onConfirm: (text: string) => void
  onDelete?: () => void
  onCancel: () => void
}

export function TextDialog({ title, initial, onConfirm, onDelete, onCancel }: Props) {
  const [value, setValue] = useState(initial)
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => ref.current?.focus(), [])

  return (
    <div className="backdrop" onClick={onCancel}>
      <form
        className="dialog"
        role="dialog"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault()
          if (value.trim()) onConfirm(value)
          else onCancel()
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onCancel()
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) e.currentTarget.requestSubmit()
        }}
      >
        <h2>{title}</h2>
        <textarea ref={ref} rows={5} value={value} onChange={(e) => setValue(e.target.value)} aria-label="Texto" />
        <p className="muted">Ctrl+Enter para confirmar.</p>
        <div className="dialog-actions">
          {onDelete && (
            <button type="button" className="danger" onClick={onDelete}>
              Excluir
            </button>
          )}
          <span style={{ flex: 1 }} />
          <button type="button" onClick={onCancel}>
            Cancelar
          </button>
          <button type="submit" className="primary">
            OK
          </button>
        </div>
      </form>
    </div>
  )
}
