import type { FormValue, FormValues, FormWidget } from '../lib/forms'
import type { PageViewport } from '../lib/pdfjs'

interface Props {
  viewport: PageViewport
  /** Prefixo único do arquivo, para agrupar botões de opção. */
  group: string
  widgets: FormWidget[]
  values: FormValues
  onChange: (field: string, value: FormValue) => void
}

/** Campos de formulário editáveis sobre a página. */
export function FormLayer({ viewport, group, widgets, values, onChange }: Props) {
  return (
    <div className="form-layer">
      {widgets.map((w) => {
        const [x1, y1] = viewport.convertToViewportPoint(w.rect.x, w.rect.y) as [number, number]
        const [x2, y2] = viewport.convertToViewportPoint(w.rect.x + w.rect.w, w.rect.y + w.rect.h) as [number, number]
        const box = {
          left: Math.min(x1, x2),
          top: Math.min(y1, y2),
          width: Math.abs(x2 - x1),
          height: Math.abs(y2 - y1),
        }
        const fontSize = Math.max(8, Math.min(box.height * 0.65, 13 * viewport.scale))
        const value = values[w.field]
        const common = {
          className: 'form-field',
          style: { ...box, fontSize },
          disabled: w.readOnly,
          title: w.field,
          'aria-label': w.field,
        }
        switch (w.kind) {
          case 'text':
            return w.multiline ? (
              <textarea key={w.id} {...common} value={String(value ?? '')} onChange={(e) => onChange(w.field, e.target.value)} />
            ) : (
              <input
                key={w.id}
                {...common}
                value={String(value ?? '')}
                maxLength={w.maxLength}
                onChange={(e) => onChange(w.field, e.target.value)}
              />
            )
          case 'checkbox':
            return (
              <input
                key={w.id}
                {...common}
                type="checkbox"
                checked={value === true}
                onChange={(e) => onChange(w.field, e.target.checked)}
              />
            )
          case 'radio':
            return (
              <input
                key={w.id}
                {...common}
                type="radio"
                name={`${group}:${w.field}`}
                checked={!!w.onValue && value === w.onValue}
                onChange={() => w.onValue && onChange(w.field, w.onValue)}
              />
            )
          case 'dropdown':
            return (
              <select key={w.id} {...common} value={String(value ?? '')} onChange={(e) => onChange(w.field, e.target.value)}>
                <option value="" />
                {w.options?.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            )
          case 'list':
            return (
              <select
                key={w.id}
                {...common}
                multiple
                value={Array.isArray(value) ? value : []}
                onChange={(e) =>
                  onChange(
                    w.field,
                    Array.from(e.target.selectedOptions, (o) => o.value),
                  )
                }
              >
                {w.options?.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            )
        }
      })}
    </div>
  )
}
