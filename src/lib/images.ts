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
