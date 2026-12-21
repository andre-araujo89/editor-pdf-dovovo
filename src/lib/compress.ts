/**
 * Reduzir o tamanho do arquivo: as fotos grandes são diminuídas e gravadas de novo
 * em JPEG, e o arquivo é salvo sem objetos que nada usa e com fluxos de objetos.
 */
import { decodePDFRawStream, PDFDocument, PDFName, PDFNumber, PDFRawStream, type PDFDict } from '@cantoo/pdf-lib'
import { dropUnreachable } from './gc'

export type Quality = 'alta' | 'media' | 'pequena'

const SETTINGS: Record<Quality, { maxSide: number; jpeg: number }> = {
  alta: { maxSide: 2500, jpeg: 0.85 },
  media: { maxSide: 1800, jpeg: 0.72 },
  pequena: { maxSide: 1200, jpeg: 0.55 },
}

function name(dict: PDFDict, key: string): string | undefined {
  const v = dict.lookup(PDFName.of(key))
  return v instanceof PDFName ? v.asString() : undefined
}

function number(dict: PDFDict, key: string): number | undefined {
  const v = dict.lookup(PDFName.of(key))
  return v instanceof PDFNumber ? v.asNumber() : undefined
}

/** Pixels RGBA de uma imagem sem compressão especial (DeviceRGB/DeviceGray, 8 bits). */
function rawToCanvas(stream: PDFRawStream, w: number, h: number, gray: boolean): HTMLCanvasElement | null {
  let data: Uint8Array
  try {
    data = decodePDFRawStream(stream).decode()
  } catch {
    return null
  }
  const ch = gray ? 1 : 3
  if (data.length < w * h * ch) return null
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  const img = ctx.createImageData(w, h)
  for (let i = 0, j = 0; i < w * h; i++, j += ch) {
    img.data[i * 4] = data[j]
    img.data[i * 4 + 1] = gray ? data[j] : data[j + 1]
    img.data[i * 4 + 2] = gray ? data[j] : data[j + 2]
    img.data[i * 4 + 3] = 255
  }
  ctx.putImageData(img, 0, 0)
  return canvas
}

async function jpegToCanvas(bytes: Uint8Array): Promise<HTMLCanvasElement | null> {
  try {
    const bmp = await createImageBitmap(new Blob([bytes as BlobPart], { type: 'image/jpeg' }))
    const canvas = document.createElement('canvas')
    canvas.width = bmp.width
    canvas.height = bmp.height
    canvas.getContext('2d')!.drawImage(bmp, 0, 0)
    bmp.close()
    return canvas
  } catch {
    return null
  }
}

/** Devolve o PDF menor, ou o mesmo arquivo se não der para ganhar espaço. */
export async function compressPdf(
  bytes: Uint8Array,
  quality: Quality,
  onProgress?: (done: number, total: number) => void,
): Promise<Uint8Array> {
  const { maxSide, jpeg } = SETTINGS[quality]
  const doc = await PDFDocument.load(bytes)
  const images = [...doc.context.enumerateIndirectObjects()].filter(
    ([, o]) => o instanceof PDFRawStream && name(o.dict, 'Subtype') === '/Image',
  ) as [import('@cantoo/pdf-lib').PDFRef, PDFRawStream][]
  let done = 0
  for (const [ref, stream] of images) {
    onProgress?.(done++, images.length)
    const d = stream.dict
    const w = number(d, 'Width') ?? 0
    const h = number(d, 'Height') ?? 0
    const filter = d.lookup(PDFName.of('Filter'))
    const filterName = filter instanceof PDFName ? filter.asString() : undefined
    const cs = name(d, 'ColorSpace')
    // Só imagens simples: máscaras, transparência e cores especiais ficam como estão.
    if (!w || !h || d.has(PDFName.of('SMask')) || d.has(PDFName.of('Mask')) || d.has(PDFName.of('Decode')) || name(d, 'ImageMask')) continue
    if (number(d, 'BitsPerComponent') !== 8) continue
    let canvas: HTMLCanvasElement | null = null
    if (filterName === '/DCTDecode' && (cs === '/DeviceRGB' || cs === '/DeviceGray')) canvas = await jpegToCanvas(stream.contents)
    else if (
      (filterName === '/FlateDecode' || filter === undefined) &&
      !d.has(PDFName.of('DecodeParms')) &&
      (cs === '/DeviceRGB' || cs === '/DeviceGray')
    )
      canvas = rawToCanvas(stream, w, h, cs === '/DeviceGray')
    if (!canvas) continue
    const k = Math.min(1, maxSide / Math.max(w, h))
    let out = canvas
    if (k < 1) {
      out = document.createElement('canvas')
      out.width = Math.max(1, Math.round(w * k))
      out.height = Math.max(1, Math.round(h * k))
      const ctx = out.getContext('2d')!
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(canvas, 0, 0, out.width, out.height)
    }
    const blob = await new Promise<Blob | null>((ok) => out.toBlob(ok, 'image/jpeg', jpeg))
    canvas.width = canvas.height = 0
    if (!blob) continue
    const jpg = new Uint8Array(await blob.arrayBuffer())
    if (jpg.length >= stream.contents.length * 0.9) continue
    const dict = doc.context.obj({
      Type: 'XObject',
      Subtype: 'Image',
      Width: out.width,
      Height: out.height,
      // O canvas sempre gera JPEG colorido.
      ColorSpace: 'DeviceRGB',
      BitsPerComponent: 8,
      Filter: 'DCTDecode',
      Length: jpg.length,
    })
    doc.context.assign(ref, PDFRawStream.of(dict, jpg))
    if (out !== canvas) out.width = out.height = 0
  }
  onProgress?.(images.length, images.length)
  dropUnreachable(doc)
  const result = await doc.save({ useObjectStreams: true })
  return result.length < bytes.length ? result : bytes
}
