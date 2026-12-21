import { useState } from 'react'
import { readCertificate, WrongCertificatePasswordError, type CertificateInfo } from '../lib/digitalSign'

export interface CertSignChoice {
  p12: Uint8Array
  password: string
  reason: string
  location: string
  visible: boolean
}

interface Props {
  pageNumber: number
  onConfirm: (c: CertSignChoice) => void
  onCancel: () => void
}

/** Assinar com certificado digital A1 (.pfx/.p12). */
export function CertSignDialog({ pageNumber, onConfirm, onCancel }: Props) {
  const [file, setFile] = useState<{ name: string; bytes: Uint8Array } | null>(null)
  const [password, setPassword] = useState('')
  const [reason, setReason] = useState('Concordo com o conteúdo do documento')
  const [location, setLocation] = useState('')
  const [visible, setVisible] = useState(true)
  const [info, setInfo] = useState<CertificateInfo | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    if (!file || !password) return
    try {
      const i = info ?? (await readCertificate(file.bytes, password))
      setInfo(i)
      if (i.validTo < new Date()) {
        setError(`Este certificado venceu em ${i.validTo.toLocaleDateString('pt-BR')}.`)
        return
      }
      onConfirm({ p12: file.bytes, password, reason, location, visible })
    } catch (e) {
      setError(e instanceof WrongCertificatePasswordError ? 'Senha do certificado incorreta.' : (e as Error).message)
    }
  }

  return (
    <div className="backdrop" onClick={onCancel}>
      <form
        className="dialog decor"
        role="dialog"
        aria-label="Assinar com certificado digital"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
        onKeyDown={(e) => e.key === 'Escape' && onCancel()}
      >
        <h2>Assinar com certificado digital</h2>
        <p>
          Use um certificado A1 (arquivo .pfx ou .p12, como e-CPF e e-CNPJ). A assinatura é o último passo: o arquivo assinado é salvo como
          cópia e não deve ser mais alterado.
        </p>
        <label className="field">
          Arquivo do certificado
          <input
            type="file"
            accept=".pfx,.p12,application/x-pkcs12"
            onChange={async (e) => {
              const f = e.target.files?.[0]
              setInfo(null)
              setError(null)
              setFile(f ? { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) } : null)
            }}
          />
        </label>
        <label className="field">
          Senha do certificado
          <input
            type="password"
            value={password}
            autoComplete="off"
            onChange={(e) => {
              setPassword(e.target.value)
              setInfo(null)
              setError(null)
            }}
          />
        </label>
        <label className="field">
          Motivo
          <input value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
        <label className="field">
          Local
          <input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Ex.: São Paulo, SP" />
        </label>
        <label className="choice">
          <input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} />
          <span>Mostrar um selo da assinatura no canto inferior direito da página {pageNumber}</span>
        </label>
        {info && (
          <p>
            Titular: <b>{info.name}</b>
            {info.document ? ` (${info.document})` : ''}, válido até {info.validTo.toLocaleDateString('pt-BR')}.
          </p>
        )}
        {error && <p className="error">{error}</p>}
        <div className="dialog-actions">
          <button type="button" onClick={onCancel}>
            Cancelar
          </button>
          <button type="submit" className="primary" disabled={!file || !password}>
            Assinar e salvar
          </button>
        </div>
      </form>
    </div>
  )
}
