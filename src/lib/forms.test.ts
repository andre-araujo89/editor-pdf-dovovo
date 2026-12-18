import { PDFDocument } from '@cantoo/pdf-lib'
import { describe, expect, it } from 'vitest'
import { buildPdf, pagesFromSource, type SourceFile } from './document'
import { readForm } from './forms'

export async function makeForm(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.addPage([600, 800])
  const page = doc.addPage([600, 800])
  const form = doc.getForm()
  form.createTextField('nome').addToPage(page, { x: 50, y: 700, width: 300, height: 24 })
  form.createCheckBox('aceito').addToPage(page, { x: 50, y: 650, width: 16, height: 16 })
  const radio = form.createRadioGroup('plano')
  radio.addOptionToPage('basico', page, { x: 50, y: 600, width: 16, height: 16 })
  radio.addOptionToPage('completo', page, { x: 100, y: 600, width: 16, height: 16 })
  const dd = form.createDropdown('estado')
  dd.addOptions(['SP', 'RJ', 'MG'])
  dd.addToPage(page, { x: 50, y: 550, width: 120, height: 24 })
  return doc.save()
}

describe('formulários', () => {
  it('lê os campos com página e posição', async () => {
    const info = await readForm(await makeForm())
    const byField = Object.fromEntries(info.widgets.map((w) => [w.field + (w.onValue ?? ''), w]))
    expect(info.widgets).toHaveLength(5)
    expect(byField.nome).toMatchObject({ kind: 'text', sourceIndex: 1 })
    expect(byField.nome.rect.x).toBeCloseTo(50, -1)
    expect(byField.nome.rect.y).toBeCloseTo(700, -1)
    expect(byField.planocompleto.kind).toBe('radio')
    expect(byField.estado.options).toEqual(['SP', 'RJ', 'MG'])
    expect(info.values.aceito).toBe(false)
  })

  it('salva preenchido e ainda editável quando o arquivo não foi reorganizado', async () => {
    const src: SourceFile = { id: 's', name: 'f.pdf', bytes: await makeForm(), pageCount: 2 }
    const edits = new Map([['s', { nome: 'José da Silva', aceito: true, plano: 'completo', estado: 'MG' }]])
    const out = await PDFDocument.load(await buildPdf(pagesFromSource(src), new Map([['s', src]]), [], edits))
    const form = out.getForm()
    expect(form.getTextField('nome').getText()).toBe('José da Silva')
    expect(form.getCheckBox('aceito').isChecked()).toBe(true)
    expect(form.getRadioGroup('plano').getSelected()).toBe('completo')
    expect(form.getDropdown('estado').getSelected()).toEqual(['MG'])
  })

  it('achata o formulário preenchido ao reorganizar páginas', async () => {
    const src: SourceFile = { id: 's', name: 'f.pdf', bytes: await makeForm(), pageCount: 2 }
    const pages = pagesFromSource(src).reverse()
    const out = await PDFDocument.load(await buildPdf(pages, new Map([['s', src]]), [], new Map([['s', { nome: 'Ana' }]])))
    expect(out.getPageCount()).toBe(2)
    expect(out.getForm().getFields()).toHaveLength(0)
  })
})
