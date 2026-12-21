/**
 * Exportar: páginas como imagens (PNG ou JPG) e o texto para um documento do Word (.docx).
 * Recebe o PDF final (com marcações, textos editados, cabeçalho e rodapé).
 */
import { openForView, pageTextBoxes, type PdfDoc } from './pdfjs'
import { buildBlocks } from './textBlocks'

export type ImageFormat = 'png' | 'jpeg'

async function renderPage(
  doc: PdfDoc,
  index: number,
  dpi: number,
  format: ImageFormat,
): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  const page = await doc.getPage(index + 1)
  const viewport = page.getViewport({ scale: dpi / 72 })
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(viewport.width)
  canvas.height = Math.ceil(viewport.height)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  await page.render({ canvas, canvasContext: ctx, viewport }).promise
  const blob = await new Promise<Blob>((ok, fail) =>
    canvas.toBlob((b) => (b ? ok(b) : fail(new Error('imagem vazia'))), format === 'png' ? 'image/png' : 'image/jpeg', 0.92),
  )
  const size = { width: canvas.width, height: canvas.height }
  canvas.width = canvas.height = 0
  page.cleanup()
  return { bytes: new Uint8Array(await blob.arrayBuffer()), ...size }
}

/** Uma imagem por página. */
export async function exportImages(
  pdf: Uint8Array,
  baseName: string,
  format: ImageFormat,
  dpi: number,
  onProgress?: (done: number, total: number) => void,
): Promise<{ name: string; bytes: Uint8Array }[]> {
  const doc = await openForView(pdf)
  const out: { name: string; bytes: Uint8Array }[] = []
  const digits = String(doc.numPages).length
  try {
    for (let i = 0; i < doc.numPages; i++) {
      onProgress?.(i, doc.numPages)
      const { bytes } = await renderPage(doc, i, dpi, format)
      out.push({ name: `${baseName}-pagina${String(i + 1).padStart(digits, '0')}.${format === 'png' ? 'png' : 'jpg'}`, bytes })
    }
  } finally {
    void doc.cleanup()
  }
  return out
}

const FONT_NAMES = { sans: 'Arial', serif: 'Times New Roman', mono: 'Courier New' } as const

/**
 * Documento do Word com o texto de cada página em parágrafos (com negrito, itálico,
 * tamanho e recuo aproximados). Cada página do PDF vira uma seção do mesmo tamanho.
 * Páginas sem texto (escaneadas e não reconhecidas) entram como imagem.
 */
export async function exportDocx(pdf: Uint8Array, onProgress?: (done: number, total: number) => void): Promise<Uint8Array> {
  const { AlignmentType, Document, ImageRun, Packer, Paragraph, TextRun } = await import('docx')
  const doc = await openForView(pdf)
  const MARGIN = 36
  const sections = []
  try {
    for (let i = 0; i < doc.numPages; i++) {
      onProgress?.(i, doc.numPages)
      const page = await doc.getPage(i + 1)
      const vp = page.getViewport({ scale: 1 })
      const [vx0, , vx1, vy1] = page.view
      const rotated = vp.rotation % 180 !== 0
      const pageW = vp.width
      const pageH = vp.height
      const children: InstanceType<typeof Paragraph>[] = []
      if (!rotated) {
        // Desenhar (bem pequeno) carrega as fontes, e assim dá para saber o que é negrito e itálico.
        const tiny = page.getViewport({ scale: 0.15 })
        const c = document.createElement('canvas')
        c.width = Math.ceil(tiny.width)
        c.height = Math.ceil(tiny.height)
        await page.render({ canvas: c, canvasContext: c.getContext('2d')!, viewport: tiny }).promise
        c.width = c.height = 0
      }
      const blocks = rotated ? [] : buildBlocks(await pageTextBoxes(doc, i)).sort((a, b) => b.y1 - a.y1 || a.x - b.x)
      if (blocks.length) {
        let lastBottom = vy1 - MARGIN
        for (const b of blocks) {
          const gap = Math.max(0, lastBottom - b.y1)
          lastBottom = b.y0
          const center = b.x + b.width / 2
          const centered = Math.abs(center - (vx0 + vx1) / 2) < 12 && b.width < (vx1 - vx0) * 0.7
          children.push(
            new Paragraph({
              alignment: centered ? AlignmentType.CENTER : AlignmentType.LEFT,
              indent: centered ? undefined : { left: Math.round(Math.max(0, b.x - vx0 - MARGIN) * 20) },
              spacing: {
                before: Math.round(Math.min(gap, 72) * 20),
                after: 0,
                line: Math.round(Math.max(b.lineHeight, b.size) * 20),
                lineRule: 'exact',
              },
              children: [
                new TextRun({
                  text: b.text,
                  bold: b.font.bold,
                  italics: b.font.italic,
                  size: Math.max(2, Math.round(b.size * 2)),
                  font: FONT_NAMES[b.font.family],
                }),
              ],
            }),
          )
        }
      } else {
        // Sem texto (ou página girada): a página entra como imagem, do tamanho da área útil.
        const img = await renderPage(doc, i, 150, 'jpeg')
        const maxW = pageW - 2 * MARGIN
        const maxH = pageH - 2 * MARGIN
        const k = Math.min(maxW / img.width, maxH / img.height)
        children.push(
          new Paragraph({
            children: [
              new ImageRun({
                type: 'jpg',
                data: img.bytes,
                transformation: { width: Math.round(img.width * k * 1.333), height: Math.round(img.height * k * 1.333) },
              }),
            ],
          }),
        )
      }
      sections.push({
        properties: {
          page: {
            size: { width: Math.round(pageW * 20), height: Math.round(pageH * 20) },
            margin: { top: MARGIN * 20, bottom: MARGIN * 20, left: MARGIN * 20, right: MARGIN * 20 },
          },
        },
        children,
      })
      page.cleanup()
    }
  } finally {
    void doc.cleanup()
  }
  const blob = await Packer.toBlob(new Document({ creator: 'Rubrica', sections }))
  return new Uint8Array(await blob.arrayBuffer())
}
