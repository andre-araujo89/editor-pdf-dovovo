/**
 * Assinatura digital com certificado A1 (arquivo .pfx ou .p12, como os da ICP-Brasil).
 * O PDF recebe um campo de assinatura e uma assinatura CMS (adbe.pkcs7.detached, SHA-256)
 * que o Acrobat e outros leitores verificam. Depois de assinado, qualquer mudança no
 * arquivo invalida a assinatura: por isso ela é sempre o último passo.
 */
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFInvalidObject,
  PDFName,
  PDFNumber,
  PDFString,
  rgb,
  StandardFonts,
} from '@cantoo/pdf-lib'

export interface CertificateInfo {
  /** Nome do titular (sem o CPF/CNPJ que a ICP-Brasil põe depois de ":"). */
  name: string
  /** CPF ou CNPJ, quando vem no nome do certificado. */
  document?: string
  issuer: string
  validFrom: Date
  validTo: Date
}

export class WrongCertificatePasswordError extends Error {
  constructor() {
    super('Senha do certificado incorreta')
  }
}

function binary(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return s
}

/** Lê o titular e a validade do certificado. Lança WrongCertificatePasswordError se a senha não abrir o arquivo. */
export async function readCertificate(p12: Uint8Array, password: string): Promise<CertificateInfo> {
  const forge = (await import('node-forge')).default
  let parsed
  try {
    parsed = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(binary(p12)), password)
  } catch (e) {
    if (/password|mac|invalid/i.test((e as Error).message)) throw new WrongCertificatePasswordError()
    throw new Error('Este arquivo não parece ser um certificado .pfx/.p12.')
  }
  const bags = parsed.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] ?? []
  const keyBags = parsed.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag] ?? []
  if (!keyBags.length) throw new Error('O certificado não tem a chave privada, que é necessária para assinar.')
  // O certificado do titular é o que não é de uma autoridade (não é CA).
  const certs = bags.map((b) => b.cert).filter((c): c is NonNullable<typeof c> => !!c)
  const own =
    certs.find((c) => !c.getExtension('basicConstraints') || !(c.getExtension('basicConstraints') as { cA?: boolean }).cA) ?? certs[0]
  if (!own) throw new Error('Nenhum certificado encontrado no arquivo.')
  const cn = String(own.subject.getField('CN')?.value ?? 'Titular')
  const [name, document] = cn.split(':')
  return {
    name: name.trim(),
    document: document?.trim() || undefined,
    issuer: String(own.issuer.getField('CN')?.value ?? own.issuer.getField('O')?.value ?? ''),
    validFrom: own.validity.notBefore,
    validTo: own.validity.notAfter,
  }
}

export interface SignOptions {
  reason: string
  location: string
  /** Selo visível: página (índice a partir de 0) e retângulo [x0, y0, x1, y1] no espaço do PDF. */
  visible?: { pageIndex: number; rect: [number, number, number, number] }
}

const SIGNATURE_LENGTH = 16384
const BYTE_RANGE_PLACEHOLDER = '**********'

function pdfText(text: string) {
  return /[^\x20-\x7e]/.test(text) ? PDFHexString.fromText(text) : PDFString.of(text)
}

/** Assina o PDF com o certificado e devolve o arquivo assinado. */
export async function signWithCertificate(pdf: Uint8Array, p12: Uint8Array, password: string, opts: SignOptions): Promise<Uint8Array> {
  const info = await readCertificate(p12, password)
  const doc = await PDFDocument.load(pdf)
  const now = new Date()
  const pageIndex = opts.visible?.pageIndex ?? 0
  const page = doc.getPage(Math.min(pageIndex, doc.getPageCount() - 1))
  let rect: [number, number, number, number] = [0, 0, 0, 0]

  if (opts.visible) {
    // Selo visível desenhado na página (o campo de assinatura fica por cima dele).
    rect = opts.visible.rect
    const [x0, y0, x1, y1] = rect
    const font = await doc.embedFont(StandardFonts.Helvetica)
    const bold = await doc.embedFont(StandardFonts.HelveticaBold)
    const blue = rgb(0.12, 0.25, 0.55)
    page.drawRectangle({ x: x0, y: y0, width: x1 - x0, height: y1 - y0, borderColor: blue, borderWidth: 1, color: rgb(0.95, 0.97, 1) })
    const lines: [string, typeof font, number][] = [
      ['Assinado digitalmente por', font, 7],
      [info.name, bold, 9],
      ...(info.document ? ([[`CPF/CNPJ: ${info.document}`, font, 7]] as [string, typeof font, number][]) : []),
      [`Data: ${now.toLocaleString('pt-BR')}`, font, 7],
      ...(opts.reason ? ([[`Motivo: ${opts.reason}`, font, 7]] as [string, typeof font, number][]) : []),
    ]
    let y = y1 - 12
    for (const [text, f, size] of lines) {
      const ok = new Set(f.getCharacterSet())
      let t = Array.from(text)
        .map((c) => (ok.has(c.codePointAt(0)!) ? c : '?'))
        .join('')
      while (t.length > 3 && f.widthOfTextAtSize(t, size) > x1 - x0 - 10) t = t.slice(0, -2) + '…'
      page.drawText(t, { x: x0 + 5, y, size, font: f, color: blue })
      y -= size + 3
    }
  }

  const ctx = doc.context
  const byteRange = PDFArray.withContext(ctx)
  byteRange.push(PDFNumber.of(0))
  for (let i = 0; i < 3; i++) byteRange.push(PDFName.of(BYTE_RANGE_PLACEHOLDER))
  const sigDict = ctx.obj({
    Type: 'Sig',
    Filter: 'Adobe.PPKLite',
    SubFilter: 'adbe.pkcs7.detached',
    ByteRange: byteRange,
    Contents: PDFHexString.of('0'.repeat(SIGNATURE_LENGTH * 2)),
    Reason: pdfText(opts.reason),
    M: PDFString.fromDate(now),
    Name: pdfText(info.name),
    Location: pdfText(opts.location),
    Prop_Build: { App: { Name: 'Rubrica' } },
  })
  // Gravado como está, fora de fluxos de objetos, para o espaço da assinatura ser achado depois.
  const raw = new Uint8Array(sigDict.sizeInBytes())
  sigDict.copyBytesInto(raw, 0)
  const sigRef = ctx.register(PDFInvalidObject.of(raw))
  const ap = ctx.formXObject([], { BBox: [0, 0, rect[2] - rect[0], rect[3] - rect[1]], Resources: {} })
  const existing = doc.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict)
  const count = (existing?.lookupMaybe(PDFName.of('Fields'), PDFArray)?.size() ?? 0) + 1
  const widget = ctx.obj({
    Type: 'Annot',
    Subtype: 'Widget',
    FT: 'Sig',
    Rect: rect,
    V: sigRef,
    T: PDFString.of(`Assinatura${count}`),
    F: 4,
    P: page.ref,
    AP: { N: ctx.register(ap) },
  })
  const widgetRef = ctx.register(widget)
  page.node.addAnnot(widgetRef)
  let acroForm = existing
  if (!acroForm) {
    acroForm = ctx.obj({ Fields: [] })
    doc.catalog.set(PDFName.of('AcroForm'), ctx.register(acroForm))
  }
  const flags = acroForm.lookupMaybe(PDFName.of('SigFlags'), PDFNumber)?.asNumber() ?? 0
  acroForm.set(PDFName.of('SigFlags'), PDFNumber.of(flags | 1 | 2))
  let fields = acroForm.lookupMaybe(PDFName.of('Fields'), PDFArray)
  if (!fields) {
    fields = ctx.obj([])
    acroForm.set(PDFName.of('Fields'), fields)
  }
  fields.push(widgetRef)

  const withPlaceholder = await doc.save({ useObjectStreams: false })

  // A biblioteca de assinatura usa Buffer, que o navegador não tem.
  const { Buffer } = await import('buffer')
  ;(globalThis as { Buffer?: unknown }).Buffer ??= Buffer
  const [{ SignPdf }, { P12Signer }] = await Promise.all([import('@signpdf/signpdf'), import('@signpdf/signer-p12')])
  const signer = new P12Signer(Buffer.from(p12), { passphrase: password })
  const signed = await new SignPdf().sign(Buffer.from(withPlaceholder), signer, now)
  return new Uint8Array(signed)
}
