import { useState } from 'react'

export type ExportChoice = { kind: 'docx' } | { kind: 'images'; format: 'png' | 'jpeg'; dpi: number }

interface Props {
  onConfirm: (choice: ExportChoice) => void
  onCancel: () => void
}

/** Escolha do formato para exportar o documento. */
export function ExportDialog({ onConfirm, onCancel }: Props) {
  const [kind, setKind] = useState<'docx' | 'png' | 'jpeg'>('docx')
  const [dpi, setDpi] = useState(150)
  return (
    <div className="backdrop" onClick={onCancel}>
      <form
        className="dialog decor"
        role="dialog"
        aria-label="Exportar"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault()
          onConfirm(kind === 'docx' ? { kind: 'docx' } : { kind: 'images', format: kind, dpi })
        }}
        onKeyDown={(e) => e.key === 'Escape' && onCancel()}
      >
        <h2>Exportar</h2>
        <label className="choice">
          <input type="radio" name="kind" checked={kind === 'docx'} onChange={() => setKind('docx')} />
          <span>
            <b>Documento do Word (.docx)</b>
            <br />O texto de cada página, com negrito, itálico e tamanhos. Páginas sem texto entram como imagem.
          </span>
        </label>
        <label className="choice">
          <input type="radio" name="kind" checked={kind === 'png'} onChange={() => setKind('png')} />
          <span>
            <b>Imagens PNG</b>
            <br />
            Uma imagem por página, com a melhor qualidade.
          </span>
        </label>
        <label className="choice">
          <input type="radio" name="kind" checked={kind === 'jpeg'} onChange={() => setKind('jpeg')} />
          <span>
            <b>Imagens JPG</b>
            <br />
            Uma imagem por página, arquivos menores.
          </span>
        </label>
        {kind !== 'docx' && (
          <label className="field">
            Resolução
            <select value={dpi} onChange={(e) => setDpi(Number(e.target.value))}>
              <option value={96}>Tela (96 dpi)</option>
              <option value={150}>Normal (150 dpi)</option>
              <option value={300}>Impressão (300 dpi)</option>
            </select>
          </label>
        )}
        <div className="dialog-actions">
          <button type="button" onClick={onCancel}>
            Cancelar
          </button>
          <button type="submit" className="primary">
            Exportar
          </button>
        </div>
      </form>
    </div>
  )
}
