import forge from 'node-forge'
import { writeFileSync } from 'node:fs'
import { PDFDocument, StandardFonts } from '@cantoo/pdf-lib'
import { describe, expect, it } from 'vitest'
import { readCertificate, signWithCertificate, WrongCertificatePasswordError } from './digitalSign'

/** Certificado de teste no formato da ICP-Brasil (NOME:CPF), autoassinado. */
function testP12(password: string): Uint8Array {
  const keys = forge.pki.rsa.generateKeyPair(1024)
  const cert = forge.pki.createCertificate()
  cert.publicKey = keys.publicKey
  cert.serialNumber = '01'
  cert.validity.notBefore = new Date(Date.now() - 86400000)
  cert.validity.notAfter = new Date(Date.now() + 365 * 86400000)
  const attrs = [
    { name: 'commonName', value: 'MARIA TESTE:12345678909' },
    { name: 'countryName', value: 'BR' },
  ]
  cert.setSubject(attrs)
  cert.setIssuer(attrs)
  cert.sign(keys.privateKey, forge.md.sha256.create())
  const asn1 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], password, { algorithm: '3des' })
  return Uint8Array.from(forge.asn1.toDer(asn1).getBytes(), (c) => c.charCodeAt(0))
}

describe('assinatura digital', () => {
  const p12 = testP12('1234')

  it('lê o titular e recusa senha errada', async () => {
    const info = await readCertificate(p12, '1234')
    expect(info.name).toBe('MARIA TESTE')
    expect(info.document).toBe('12345678909')
    await expect(readCertificate(p12, 'errada')).rejects.toBeInstanceOf(WrongCertificatePasswordError)
  })

  it('assina com selo visível e a faixa de bytes cobre o arquivo todo', async () => {
    const doc = await PDFDocument.create()
    const font = await doc.embedFont(StandardFonts.Helvetica)
    doc.addPage([595, 842]).drawText('Contrato', { x: 50, y: 780, font, size: 20 })
    const signed = await signWithCertificate(await doc.save(), p12, '1234', {
      reason: 'Concordo com o conteúdo',
      location: 'São Paulo',
      visible: { pageIndex: 0, rect: [360, 40, 560, 110] },
    })
    if (process.env.RUBRICA_SIGNED_OUT) writeFileSync(process.env.RUBRICA_SIGNED_OUT, signed)
    const text = new TextDecoder('latin1').decode(signed)
    const m = /\/ByteRange\s*\[\s*0\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/.exec(text)
    expect(m).not.toBeNull()
    const [a, b, c] = m!.slice(1).map(Number)
    expect(b + c).toBe(signed.length)
    expect(text.slice(a, b).startsWith('<3082')).toBe(true)
  }, 30000)
})
