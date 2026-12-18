import { useEffect, useRef, useState } from 'react'

interface AskProps {
  fileName: string
  wrong: boolean
  onConfirm: (password: string) => void
  onCancel: () => void
}

/** Pede a senha para abrir um PDF protegido. */
export function AskPasswordDialog({ fileName, wrong, onConfirm, onCancel }: AskProps) {
  const [value, setValue] = useState('')
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => ref.current?.focus(), [])
  return (
    <div className="backdrop">
      <form
        className="dialog"
        role="dialog"
        aria-label="Senha do documento"
        onSubmit={(e) => {
          e.preventDefault()
          if (value) onConfirm(value)
        }}
        onKeyDown={(e) => e.key === 'Escape' && onCancel()}
      >
        <h2>Senha do documento</h2>
        <p>“{fileName}” está protegido. Digite a senha para abrir.</p>
        <input ref={ref} type="password" value={value} onChange={(e) => setValue(e.target.value)} aria-label="Senha" autoComplete="off" />
        {wrong && <p className="error">Senha incorreta. Tente de novo.</p>}
        <div className="dialog-actions">
          <span style={{ flex: 1 }} />
          <button type="button" onClick={onCancel}>
            Cancelar
          </button>
          <button type="submit" className="primary" disabled={!value}>
            Abrir
          </button>
        </div>
      </form>
    </div>
  )
}

interface ProtectProps {
  current: string | null
  onConfirm: (password: string | null) => void
  onCancel: () => void
}

/** Define ou remove a senha que o PDF salvo vai pedir para abrir. */
export function ProtectDialog({ current, onConfirm, onCancel }: ProtectProps) {
  const [pw, setPw] = useState('')
  const [again, setAgain] = useState('')
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => ref.current?.focus(), [])
  const mismatch = again.length > 0 && pw !== again
  return (
    <div className="backdrop" onClick={onCancel}>
      <form
        className="dialog"
        role="dialog"
        aria-label="Proteger com senha"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault()
          if (pw && pw === again) onConfirm(pw)
        }}
        onKeyDown={(e) => e.key === 'Escape' && onCancel()}
      >
        <h2>Proteger com senha</h2>
        <p>
          {current
            ? 'O documento já está protegido. Você pode trocar ou remover a senha.'
            : 'Ao salvar, o PDF vai pedir esta senha para abrir.'}
        </p>
        <label className="field">
          Nova senha
          <input ref={ref} type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" />
        </label>
        <label className="field">
          Repita a senha
          <input type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" />
        </label>
        {mismatch && <p className="error">As senhas não são iguais.</p>}
        <p className="muted">Guarde a senha: sem ela, o arquivo não abre.</p>
        <div className="dialog-actions">
          {current && (
            <button type="button" className="danger" onClick={() => onConfirm(null)}>
              Remover senha
            </button>
          )}
          <span style={{ flex: 1 }} />
          <button type="button" onClick={onCancel}>
            Cancelar
          </button>
          <button type="submit" className="primary" disabled={!pw || pw !== again}>
            Proteger
          </button>
        </div>
      </form>
    </div>
  )
}
