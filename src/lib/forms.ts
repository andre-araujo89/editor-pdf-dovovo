import { PDFCheckBox, PDFDict, PDFDocument, PDFDropdown, PDFOptionList, PDFRadioGroup, PDFTextField, type PDFField } from '@cantoo/pdf-lib'

export type FieldKind = 'text' | 'checkbox' | 'radio' | 'dropdown' | 'list'
export type FormValue = string | boolean | string[]
export type FormValues = Record<string, FormValue>

/** Um campo visível (widget) de formulário numa página. */
export interface FormWidget {
  id: string
  field: string
  kind: FieldKind
  /** Página do arquivo de origem (começa em 0). */
  sourceIndex: number
  rect: { x: number; y: number; w: number; h: number }
  options?: string[]
  /** Para botões de opção: o valor que este botão representa. */
  onValue?: string
  multiline?: boolean
  readOnly: boolean
  maxLength?: number
}

export interface FormInfo {
  widgets: FormWidget[]
  /** Valores atuais gravados no arquivo. */
  values: FormValues
}

function kindOf(field: PDFField): FieldKind | null {
  if (field instanceof PDFTextField) return 'text'
  if (field instanceof PDFCheckBox) return 'checkbox'
  if (field instanceof PDFRadioGroup) return 'radio'
  if (field instanceof PDFDropdown) return 'dropdown'
  if (field instanceof PDFOptionList) return 'list'
  return null // botões e campos de assinatura digital ficam de fora
}

function valueOf(field: PDFField): FormValue | undefined {
  if (field instanceof PDFTextField) return field.getText() ?? ''
  if (field instanceof PDFCheckBox) return field.isChecked()
  if (field instanceof PDFRadioGroup) return field.getSelected() ?? ''
  if (field instanceof PDFDropdown) return field.getSelected()[0] ?? ''
  if (field instanceof PDFOptionList) return field.getSelected()
  return undefined
}

/** Lê os campos de formulário de um PDF. Devolve listas vazias se não houver formulário. */
export async function readForm(bytes: Uint8Array): Promise<FormInfo> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true })
  const form = doc.getForm()
  const pages = doc.getPages()
  // Mapa: dicionário do widget -> índice da página, procurando nas anotações de cada página.
  const pageOfWidget = new Map<PDFDict, number>()
  pages.forEach((page, i) => {
    const annots = page.node.Annots()
    if (!annots) return
    for (let k = 0; k < annots.size(); k++) {
      const d = annots.lookupMaybe(k, PDFDict)
      if (d) pageOfWidget.set(d, i)
    }
  })

  const widgets: FormWidget[] = []
  const values: FormValues = {}
  let n = 0
  for (const field of form.getFields()) {
    const kind = kindOf(field)
    if (!kind) continue
    const name = field.getName()
    const value = valueOf(field)
    if (value !== undefined) values[name] = value
    const options =
      field instanceof PDFDropdown || field instanceof PDFOptionList
        ? field.getOptions()
        : field instanceof PDFRadioGroup
          ? field.getOptions()
          : undefined
    field.acroField.getWidgets().forEach((w, idx) => {
      const page = pageOfWidget.get(w.dict)
      if (page === undefined) return
      const r = w.getRectangle()
      if (r.width <= 0 || r.height <= 0) return
      widgets.push({
        id: `w${n++}`,
        field: name,
        kind,
        sourceIndex: page,
        rect: { x: r.x, y: r.y, w: r.width, h: r.height },
        options,
        // Em grupos de opção, getOptions() segue a ordem dos widgets.
        onValue: kind === 'radio' ? (options?.[idx] ?? w.getOnValue()?.decodeText()) : undefined,
        multiline: field instanceof PDFTextField ? field.isMultiline() : undefined,
        readOnly: field.isReadOnly(),
        maxLength: field instanceof PDFTextField ? field.getMaxLength() : undefined,
      })
    })
  }
  return { widgets, values }
}

/** Grava os valores editados nos campos do documento. Ignora campos que não existem mais. */
export function applyFormValues(doc: PDFDocument, values: FormValues): void {
  const form = doc.getForm()
  for (const [name, value] of Object.entries(values)) {
    const field = form.getFieldMaybe(name)
    if (!field) continue
    try {
      if (field instanceof PDFTextField) {
        const max = field.getMaxLength()
        const text = String(value)
        field.setText(max !== undefined ? text.slice(0, max) : text)
      } else if (field instanceof PDFCheckBox) {
        if (value) field.check()
        else field.uncheck()
      } else if (field instanceof PDFRadioGroup) {
        if (value) field.select(String(value))
        else field.clear()
      } else if (field instanceof PDFDropdown) {
        if (value) field.select(String(value))
        else field.clear()
      } else if (field instanceof PDFOptionList) {
        const list = Array.isArray(value) ? value : [String(value)]
        if (list.length) field.select(list)
        else field.clear()
      }
    } catch {
      // Valor incompatível com o campo (ex.: opção que não existe): mantém o original.
    }
  }
}
