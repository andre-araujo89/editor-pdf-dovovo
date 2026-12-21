import { useState } from 'react'
import type { Quality } from '../lib/compress'

interface Props {
  onConfirm: (q: Quality) => void
  onCancel: () => void
}

const OPTIONS: [Quality, string, string][] = [
  ['alta', 'Alta qualidade', 'Reduz pouco. Fotos continuam nítidas mesmo ampliadas.'],
  ['media', 'Equilibrado', 'Bom para enviar por e-mail ou WhatsApp.'],
  ['pequena', 'Menor arquivo', 'Reduz o máximo. Fotos perdem detalhe ao ampliar.'],
]

/** Escolha de quanto reduzir o arquivo. */
export function CompressDialog({ onConfirm, onCancel }: Props) {
  const [q, setQ] = useState<Quality>('media')
  return (
    <div className="backdrop" onClick={onCancel}>
      <form
        className="dialog decor"
        role="dialog"
        aria-label="Reduzir tamanho"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault()
          onConfirm(q)
        }}
        onKeyDown={(e) => e.key === 'Escape' && onCancel()}
      >
        <h2>Reduzir tamanho</h2>
        <p>Salva uma cópia menor do documento. O texto continua igual; só as fotos e imagens são diminuídas.</p>
        {OPTIONS.map(([value, label, hint]) => (
          <label key={value} className="choice">
            <input type="radio" name="q" checked={q === value} onChange={() => setQ(value)} />
            <span>
              <b>{label}</b>
              <br />
              {hint}
            </span>
          </label>
        ))}
        <div className="dialog-actions">
          <button type="button" onClick={onCancel}>
            Cancelar
          </button>
          <button type="submit" className="primary">
            Reduzir e salvar
          </button>
        </div>
      </form>
    </div>
  )
}
