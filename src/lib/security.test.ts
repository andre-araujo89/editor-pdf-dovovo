import { PDFDocument, StandardFonts } from '@cantoo/pdf-lib'
import { describe, expect, it } from 'vitest'
import { isEncrypted, protectPdf, unlockPdf, WrongPasswordError } from './security'

async function samplePdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  doc.addPage().drawText('Contrato', { x: 50, y: 700, font, size: 20 })
  return doc.save()
}

describe('senha', () => {
  it('protege e destrava com a senha certa', async () => {
    const plain = await samplePdf()
    expect(await isEncrypted(plain)).toBe(false)
    const locked = await protectPdf(plain, 'abc123')
    expect(await isEncrypted(locked)).toBe(true)
    await expect(PDFDocument.load(locked)).rejects.toThrow()
    await expect(unlockPdf(locked, 'errada')).rejects.toBeInstanceOf(WrongPasswordError)
    const open = await unlockPdf(locked, 'abc123')
    expect(await isEncrypted(open)).toBe(false)
    expect((await PDFDocument.load(open)).getPageCount()).toBe(1)
  })

  it('abre sem pedir senha um PDF que só tem restrições', async () => {
    const doc = await PDFDocument.load(await samplePdf())
    doc.encrypt({ ownerPassword: 'dono', permissions: { modifying: false } })
    const restricted = await doc.save()
    expect(await isEncrypted(restricted)).toBe(true)
    const open = await unlockPdf(restricted)
    expect(await isEncrypted(open)).toBe(false)
  })

  it('sem senha não muda nada', async () => {
    const plain = await samplePdf()
    expect(await protectPdf(plain, null)).toBe(plain)
  })
})
