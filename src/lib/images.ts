import type { PendingImage } from '../components/AnnotationLayer'

function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(r.result as string)
    r.onerror = () => reject(r.error)
    r.readAsDataURL(file)
  })
}

/**
 * Lê uma imagem escolhida pelo usuário. JPEG e PNG ficam como estão; outros
 * formatos (WebP, GIF, BMP, SVG…) são convertidos para PNG, que o PDF aceita.
 */
export async function loadImageFile(file: File): Promise<PendingImage> {
  const url = await readAsDataUrl(file)
  const img = new Image()
  img.src = url
  await img.decode()
  const width = img.naturalWidth || 300
  const height = img.naturalHeight || 300
  if (/^data:image\/(png|jpeg);/.test(url)) return { src: url, width, height }
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  canvas.getContext('2d')!.drawImage(img, 0, 0, width, height)
  return { src: canvas.toDataURL('image/png'), width, height }
}

const IMAGE_RE = /\.(jpe?g|png|webp|gif|bmp|tiff?|heic|avif)$/i

export function isImageFile(f: File): boolean {
  return f.type.startsWith('image/') || IMAGE_RE.test(f.name)
}

/** Tamanho A4 em pontos. */
const A4: [number, number] = [595.28, 841.89]

/**
 * Cria um PDF com uma página A4 por imagem (em pé ou deitada conforme a imagem),
 * com a imagem centralizada e inteira. Usado para abrir fotos e digitalizações como PDF.
 */
export async function imagesToPdf(files: File[]): Promise<File> {
  const { PDFDocument } = await import('@cantoo/pdf-lib')
  const doc = await PDFDocument.create()
  for (const file of files) {
    const img = await loadImageFile(file)
    const bytes = Uint8Array.from(atob(img.src.split(',')[1]), (c) => c.charCodeAt(0))
    const embedded = img.src.startsWith('data:image/jpeg') ? await doc.embedJpg(bytes) : await doc.embedPng(bytes)
    const landscape = img.width > img.height
    const [pw, ph] = landscape ? [A4[1], A4[0]] : A4
    const margin = 18
    // Cabe na folha; imagens pequenas não são ampliadas além de 1 pixel por ponto.
    const k = Math.min(1, (pw - 2 * margin) / img.width, (ph - 2 * margin) / img.height)
    const w = img.width * k
    const h = img.height * k
    doc.addPage([pw, ph]).drawImage(embedded, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h })
  }
  const name = files.length === 1 ? files[0].name.replace(/\.[^.]+$/, '') : 'imagens'
  return new File([(await doc.save()) as BlobPart], `${name}.pdf`, { type: 'application/pdf' })
}
