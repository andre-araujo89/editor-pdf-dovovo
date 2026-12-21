import { useState } from 'react'
import { EMPTY_DECOR, type Align, type Decor } from '../lib/decor'

interface Props {
  initial: Decor | null
  onConfirm: (decor: Decor | null) => void
  onCancel: () => void
}

const ALIGNS: [Align, string][] = [
  ['left', 'Esquerda'],
  ['center', 'Centro'],
  ['right', 'Direita'],
]

function AlignSelect({ value, onChange, label }: { value: Align; onChange: (a: Align) => void; label: string }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value as Align)} aria-label={label}>
      {ALIGNS.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  )
}

/** Cabeçalho, rodapé, números de página e marca d'água para todas as páginas. */
export function DecorDialog({ initial, onConfirm, onCancel }: Props) {
  const [d, setD] = useState<Decor>(initial ?? { ...EMPTY_DECOR, numbering: 'Página {n} de {total}' })
  const set = <K extends keyof Decor>(k: K, v: Decor[K]) => setD((old) => ({ ...old, [k]: v }))
  return (
    <div className="backdrop" onClick={onCancel}>
      <form
        className="dialog decor"
        role="dialog"
        aria-label="Cabeçalho, rodapé e marca d'água"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault()
          onConfirm(d)
        }}
        onKeyDown={(e) => e.key === 'Escape' && onCancel()}
      >
        <h2>Cabeçalho, rodapé e marca d'água</h2>
        <p>
          Vale para todas as páginas. Use {'{n}'} para o número da página, {'{total}'} para o total e {'{data}'} para a data de hoje.
        </p>
        <label className="field">
          Cabeçalho
          <span className="row">
            <input value={d.header} onChange={(e) => set('header', e.target.value)} placeholder="Ex.: Contrato de aluguel" />
            <AlignSelect value={d.headerAlign} onChange={(a) => set('headerAlign', a)} label="Posição do cabeçalho" />
          </span>
        </label>
        <label className="field">
          Rodapé
          <span className="row">
            <input value={d.footer} onChange={(e) => set('footer', e.target.value)} placeholder="Ex.: Confidencial" />
            <AlignSelect value={d.footerAlign} onChange={(a) => set('footerAlign', a)} label="Posição do rodapé" />
          </span>
        </label>
        <label className="field">
          Números de página
          <span className="row">
            <input value={d.numbering} onChange={(e) => set('numbering', e.target.value)} placeholder="Vazio = sem números" />
            <AlignSelect value={d.numberingAlign} onChange={(a) => set('numberingAlign', a)} label="Posição dos números" />
          </span>
        </label>
        <span className="row">
          <label className="field">
            Começar em
            <input type="number" min={0} value={d.start} onChange={(e) => set('start', Math.max(0, Number(e.target.value) || 0))} />
          </label>
          <label className="field">
            Tamanho da letra
            <input
              type="number"
              min={6}
              max={36}
              value={d.size}
              onChange={(e) => set('size', Math.min(36, Math.max(6, Number(e.target.value) || 10)))}
            />
          </label>
        </span>
        <label className="field">
          Marca d'água
          <input value={d.watermark} onChange={(e) => set('watermark', e.target.value)} placeholder="Ex.: CÓPIA, RASCUNHO" />
        </label>
        <div className="dialog-actions">
          {initial && (
            <button type="button" className="danger" onClick={() => onConfirm(null)}>
              Tirar tudo
            </button>
          )}
          <span style={{ flex: 1 }} />
          <button type="button" onClick={onCancel}>
            Cancelar
          </button>
          <button type="submit" className="primary">
            Aplicar
          </button>
        </div>
      </form>
    </div>
  )
}
