/**
 * Impressão: desenha cada página do PDF final (com marcações) como imagem numa área
 * que só aparece na impressão e abre a janela "Imprimir" do sistema.
 */
import { openForView } from './pdfjs'

/** Resolução das imagens de impressão, em pontos por polegada. */
const PRINT_DPI = 200

export async function printPdf(bytes: Uint8Array, onProgress?: (done: number, total: number) => void): Promise<void> {
  const doc = await openForView(bytes)
  const root = document.createElement('div')
  root.id = 'print-root'
  const urls: string[] = []
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      onProgress?.(i - 1, doc.numPages)
      const page = await doc.getPage(i)
      const viewport = page.getViewport({ scale: PRINT_DPI / 72 })
      const canvas = document.createElement('canvas')
      canvas.width = Math.ceil(viewport.width)
      canvas.height = Math.ceil(viewport.height)
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      await page.render({ canvas, canvasContext: ctx, viewport }).promise
      const blob = await new Promise<Blob>((ok, fail) =>
        canvas.toBlob((b) => (b ? ok(b) : fail(new Error('imagem vazia'))), 'image/jpeg', 0.92),
      )
      canvas.width = canvas.height = 0
      page.cleanup()
      const url = URL.createObjectURL(blob)
      urls.push(url)
      const sheet = document.createElement('div')
      sheet.className = 'print-page'
      const img = document.createElement('img')
      img.src = url
      img.alt = ''
      sheet.append(img)
      root.append(sheet)
    }
    onProgress?.(doc.numPages, doc.numPages)
    document.body.append(root)
    await Promise.all([...root.querySelectorAll('img')].map((img) => img.decode().catch(() => {})))
    await new Promise<void>((done) => {
      const finish = () => {
        window.removeEventListener('afterprint', finish)
        done()
      }
      window.addEventListener('afterprint', finish)
      window.print()
      // Alguns sistemas não avisam o fim da impressão; window.print() já bloqueou até aqui.
      setTimeout(finish, 1000)
    })
  } finally {
    root.remove()
    urls.forEach((u) => URL.revokeObjectURL(u))
    void doc.cleanup()
  }
}
