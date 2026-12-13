import { useEffect, useLayoutEffect, useRef, type CSSProperties } from 'react'

interface Props {
  value: string
  onChange: (v: string) => void
  /** Confirma (ao sair do campo ou com Ctrl+Enter). */
  onCommit: () => void
  onCancel: () => void
  style: CSSProperties
  /** Quebra as linhas pela largura (parágrafo) ou só no Enter. */
  wrap: boolean
}

/** Caixa de texto que aparece em cima da página, no lugar do texto sendo editado. */
export function InlineTextEditor({ value, onChange, onCommit, onCancel, style, wrap }: Props) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const done = useRef(false)

  useEffect(() => {
    const el = ref.current!
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  }, [])

  // A caixa cresce com o texto, como num editor de documentos.
  useLayoutEffect(() => {
    const el = ref.current!
    el.style.height = '0px'
    el.style.height = `${el.scrollHeight}px`
    if (!wrap) {
      el.style.width = '0px'
      el.style.width = `${Math.max(el.scrollWidth + 4, Number.parseFloat(String(style.minWidth ?? 0)))}px`
    }
  }, [value, wrap, style.minWidth])

  function finish(commit: boolean) {
    if (done.current) return
    done.current = true
    if (commit) onCommit()
    else onCancel()
  }

  return (
    <textarea
      ref={ref}
      className="inline-editor"
      value={value}
      spellCheck
      wrap={wrap ? 'soft' : 'off'}
      style={style}
      onChange={(e) => onChange(e.target.value)}
      onBlur={() => finish(true)}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Escape') finish(false)
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) finish(true)
      }}
      aria-label="Editar texto"
    />
  )
}
