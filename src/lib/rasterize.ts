/**
 * Troca páginas do PDF por uma imagem delas mesmas. Usado pela tarja quando há imagens
 * ou objetos por baixo dela: na imagem, o que estava sob a tarja deixa de existir.
 */
import { PDFDocument, PDFName } from '@cantoo/pdf-lib'
import { dropUnreachable } from './gc'
import { openForView } from './pdfjs'

const RASTER_DPI = 200

export async function rasterizePages(bytes: Uint8Array, indexes: number[]): Promise<Uint8Array> {
  const view = await openForView(bytes)
  const doc = await PDFDocument.load(bytes)
  try {
    for (const i of indexes) {
      const page = await view.getPage(i + 1)
      // Sem a rotação da página: a imagem ocupa a área visível no sistema de coordenadas do PDF.
      const viewport = page.getViewport({ scale: RASTER_DPI / 72, rotation: 0 })
      const canvas = document.createElement('canvas')
      canvas.width = Math.ceil(viewport.width)
      canvas.height = Math.ceil(viewport.height)
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      await page.render({ canvas, canvasContext: ctx, viewport, annotationMode: 0 }).promise
      const blob = await new Promise<Blob>((ok, fail) =>
        canvas.toBlob((b) => (b ? ok(b) : fail(new Error('imagem vazia'))), 'image/jpeg', 0.92),
      )
      canvas.width = canvas.height = 0
      const img = await doc.embedJpg(new Uint8Array(await blob.arrayBuffer()))
      const target = doc.getPage(i)
      const [x0, y0, x1, y1] = page.view
      // Conteúdo novo: só a imagem. Recursos antigos (fontes, imagens) saem da página.
      target.node.set(PDFName.of('Resources'), doc.context.obj({}))
      target.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(new Uint8Array())))
      target.node.delete(PDFName.of('Annots'))
      target.drawImage(img, { x: x0, y: y0, width: x1 - x0, height: y1 - y0 })
      page.cleanup()
    }
  } finally {
    void view.cleanup()
  }
  dropUnreachable(doc)
  return doc.save()
}
