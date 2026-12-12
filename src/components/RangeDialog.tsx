import { useEffect, useRef, useState } from 'react'

interface Props {
  title: string
  description: string
  initial: string
  confirmLabel: string
  onConfirm: (value: string) => string | null
  onCancel: () => void
}

/** Pede um intervalo de páginas. onConfirm devolve uma mensagem de erro, ou null se deu certo. */
export function RangeDialog({ title, description, initial, confirmLabel, onConfirm, onCancel }: Props) {
  const [value, setValue] = useState(initial)
  const [error, setError] = useState<string | null>(null)
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => ref.current?.select(), [])

  return (
    <div className="backdrop" onClick={onCancel}>
      <form
        className="dialog"
        role="dialog"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault()
          setError(onConfirm(value))
        }}
        onKeyDown={(e) => e.key === 'Escape' && onCancel()}
      >
        <h2>{title}</h2>
        <p>{description}</p>
        <input ref={ref} value={value} onChange={(e) => setValue(e.target.value)} aria-label="Páginas" />
        {error && <p className="error">{error}</p>}
        <div className="dialog-actions">
          <button type="button" onClick={onCancel}>
            Cancelar
          </button>
          <button type="submit" className="primary">
            {confirmLabel}
          </button>
        </div>
      </form>
    </div>
  )
}
