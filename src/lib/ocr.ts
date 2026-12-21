/**
 * Reconhecer texto (OCR) em páginas escaneadas: a página é desenhada como imagem, o
 * Tesseract acha as palavras e elas entram no PDF como texto invisível por cima da
 * imagem. Assim a página pode ser buscada, selecionada e copiada.
 * Os arquivos do Tesseract (português e inglês) vão junto com o aplicativo: não precisa de internet.
 */
import {
  beginText,
  endText,
  popGraphicsState,
  pushGraphicsState,
  setCharacterSqueeze,
  setFontAndSize,
  setTextMatrix,
  setTextRenderingMode,
  showText,
  StandardFonts,
  TextRenderingMode,
  type PDFDocument,
  type PDFFont,
} from '@cantoo/pdf-lib'
import type { PdfDoc } from './pdfjs'

/** Palavra achada, já no espaço do PDF: começo da linha de base, direção e tamanho. */
export interface OcrWord {
  text: string
  x: number
  y: number
  /** Ângulo da linha de base, em radianos. */
  angle: number
  width: number
  height: number
}

const OCR_DPI = 300

type TesseractWorker = Awaited<ReturnType<typeof import('tesseract.js').createWorker>>
let worker: Promise<TesseractWorker> | null = null

function getWorker(): Promise<TesseractWorker> {
  worker ??= (async () => {
    const { createWorker, OEM } = await import('tesseract.js')
    const base = new URL(`${import.meta.env.BASE_URL}ocr/`, location.href).href
    return createWorker(['por', 'eng'], OEM.LSTM_ONLY, {
      workerPath: base + 'worker.min.js',
      corePath: base + 'core',
      langPath: base + 'lang',
      gzip: true,
      cacheMethod: 'none',
      workerBlobURL: false,
    })
  })()
  worker.catch(() => (worker = null))
  return worker
}

/** A página já tem texto de verdade? (Páginas escaneadas costumam não ter nenhum.) */
export async function pageHasText(doc: PdfDoc, index: number): Promise<boolean> {
  const page = await doc.getPage(index + 1)
  const content = await page.getTextContent()
  const chars = content.items.reduce((n, it) => n + ('str' in it ? it.str.replace(/\s/g, '').length : 0), 0)
  return chars >= 3
}

/** Acha as palavras de uma página do PDF (índice a partir de 0). */
export async function recognizePage(doc: PdfDoc, index: number): Promise<OcrWord[]> {
  const page = await doc.getPage(index + 1)
  // Desenha como a página aparece (com a rotação dela), para o texto ficar em pé.
  const viewport = page.getViewport({ scale: OCR_DPI / 72 })
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(viewport.width)
  canvas.height = Math.ceil(viewport.height)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  await page.render({ canvas, canvasContext: ctx, viewport }).promise
  const w = await getWorker()
  const { data } = await w.recognize(canvas, {}, { blocks: true, text: false })
  canvas.width = canvas.height = 0
  page.cleanup()
  const words: OcrWord[] = []
  for (const block of data.blocks ?? []) {
    for (const para of block.paragraphs) {
      for (const line of para.lines) {
        for (const word of line.words) {
          const text = word.text.trim()
          if (!text || word.confidence < 30) continue
          const { x0, y0, x1, y1 } = word.bbox
          // Cantos na tela -> pontos no PDF (lida com páginas giradas).
          const [ax, ay] = viewport.convertToPdfPoint(x0, y1)
          const [bx, by] = viewport.convertToPdfPoint(x1, y1)
          const [cx, cy] = viewport.convertToPdfPoint(x0, y0)
          words.push({
            text,
            x: ax,
            y: ay,
            angle: Math.atan2(by - ay, bx - ax),
            width: Math.hypot(bx - ax, by - ay),
            height: Math.hypot(cx - ax, cy - ay),
          })
        }
      }
    }
  }
  return words
}

/** Escreve as palavras como texto invisível na página (índice a partir de 0). */
export async function addInvisibleText(pdf: PDFDocument, index: number, words: OcrWord[], fonts: Map<string, PDFFont>): Promise<void> {
  if (!words.length) return
  let font = fonts.get('ocr')
  if (!font) {
    font = await pdf.embedFont(StandardFonts.Helvetica)
    fonts.set('ocr', font)
  }
  const page = pdf.getPage(index)
  const key = page.node.newFontDictionary('OCR', font.ref)
  const supported = new Set(font.getCharacterSet())
  const ops = [pushGraphicsState(), beginText(), setTextRenderingMode(TextRenderingMode.Invisible)]
  for (const wd of words) {
    const text = Array.from(wd.text)
      .map((ch) => (supported.has(ch.codePointAt(0)!) ? ch : '?'))
      .join('')
    // Tamanho pela altura da palavra; a largura é ajustada com a escala horizontal.
    const size = Math.max(1, wd.height * 0.85)
    const natural = font.widthOfTextAtSize(text + ' ', size)
    if (natural <= 0) continue
    const cos = Math.cos(wd.angle)
    const sin = Math.sin(wd.angle)
    // A linha de base fica um pouco acima da parte de baixo da caixa (descendentes).
    const lift = wd.height * 0.2
    ops.push(
      setFontAndSize(key, size),
      setCharacterSqueeze(((wd.width * 1.05) / natural) * 100),
      setTextMatrix(cos, sin, -sin, cos, wd.x - sin * lift, wd.y + cos * lift),
      showText(font.encodeText(text + ' ')),
    )
  }
  ops.push(endText(), popGraphicsState())
  page.pushOperators(...ops)
}
