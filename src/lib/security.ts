/**
 * PDFs protegidos por senha: destrava ao abrir (o resto do editor trabalha com o arquivo
 * aberto) e protege de novo ao salvar.
 */
import { PDFDict, PDFDocument, PDFName, PDFStream } from '@cantoo/pdf-lib'

/** Senha digitada não abre o arquivo. */
export class WrongPasswordError extends Error {
  constructor() {
    super('Senha incorreta')
  }
}

const latin1 = new TextDecoder('latin1')

/** Verificação rápida: sem a palavra /Encrypt no começo nem no fim, o arquivo não tem senha. */
function mayBeEncrypted(bytes: Uint8Array): boolean {
  const head = latin1.decode(bytes.subarray(0, 65536))
  const tail = latin1.decode(bytes.subarray(Math.max(0, bytes.length - 1_048_576)))
  return head.includes('/Encrypt') || tail.includes('/Encrypt')
}

/** O arquivo está criptografado (tem senha para abrir ou restrições)? */
export async function isEncrypted(bytes: Uint8Array): Promise<boolean> {
  if (!mayBeEncrypted(bytes)) return false
  try {
    await PDFDocument.load(bytes)
    return false
  } catch (e) {
    return (e as Error).name === 'EncryptedPDFError' || /encrypted/i.test((e as Error).message)
  }
}

/**
 * Devolve uma cópia sem criptografia. Tenta primeiro a senha vazia, que abre arquivos
 * só com restrições (sem senha para abrir). Sem senha certa, lança WrongPasswordError.
 */
export async function unlockPdf(bytes: Uint8Array, password = ''): Promise<Uint8Array> {
  let doc: PDFDocument
  try {
    doc = await PDFDocument.load(bytes, { password })
  } catch (e) {
    if (/password/i.test((e as Error).message)) throw new WrongPasswordError()
    throw e
  }
  dropSecurityLeftovers(doc)
  return doc.save()
}

/**
 * Depois de destravado, o documento ainda guarda o dicionário de criptografia e os
 * fluxos de objetos já lidos; sem tirá-los, o arquivo salvo parece protegido de novo.
 */
function dropSecurityLeftovers(doc: PDFDocument): void {
  const { context } = doc
  for (const [ref, obj] of context.enumerateIndirectObjects()) {
    const dict = obj instanceof PDFStream ? obj.dict : obj instanceof PDFDict ? obj : null
    if (!dict) continue
    const type = dict.get(PDFName.of('Type'))?.toString()
    const isSecurity = dict.has(PDFName.of('Filter')) && dict.has(PDFName.of('O')) && dict.has(PDFName.of('U'))
    if (type === '/ObjStm' || type === '/XRef' || isSecurity) context.delete(ref)
  }
  delete context.trailerInfo.Encrypt
}

/** Protege o PDF com senha para abrir (AES-256). Sem senha, devolve os bytes como estão. */
export async function protectPdf(bytes: Uint8Array, password: string | null): Promise<Uint8Array> {
  if (!password) return bytes
  const doc = await PDFDocument.load(bytes)
  doc.encrypt({ userPassword: password, ownerPassword: password })
  return doc.save()
}
