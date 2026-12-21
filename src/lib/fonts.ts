import { PDFDocument, StandardFonts, type PDFFont } from '@cantoo/pdf-lib'
import type { FontStyle } from './textBlocks'

/** Fonte padrão do PDF mais parecida com o estilo pedido. */
export function standardFontFor(style: FontStyle): StandardFonts {
  const { family, bold, italic } = style
  if (family === 'serif') {
    if (bold && italic) return StandardFonts.TimesRomanBoldItalic
    if (bold) return StandardFonts.TimesRomanBold
    if (italic) return StandardFonts.TimesRomanItalic
    return StandardFonts.TimesRoman
  }
  if (family === 'mono') {
    if (bold && italic) return StandardFonts.CourierBoldOblique
    if (bold) return StandardFonts.CourierBold
    if (italic) return StandardFonts.CourierOblique
    return StandardFonts.Courier
  }
  if (bold && italic) return StandardFonts.HelveticaBoldOblique
  if (bold) return StandardFonts.HelveticaBold
  if (italic) return StandardFonts.HelveticaOblique
  return StandardFonts.Helvetica
}

/** Fonte CSS equivalente, para mostrar na tela com as mesmas medidas. */
export function cssFontFor(style: FontStyle): { fontFamily: string; fontWeight: string; fontStyle: string } {
  const fontFamily =
    style.family === 'serif'
      ? '"Times New Roman", Times, "Liberation Serif", serif'
      : style.family === 'mono'
        ? '"Courier New", Courier, "Liberation Mono", monospace'
        : 'Helvetica, Arial, "Liberation Sans", sans-serif'
  return { fontFamily, fontWeight: style.bold ? 'bold' : 'normal', fontStyle: style.italic ? 'italic' : 'normal' }
}

let measureDoc: Promise<PDFDocument> | null = null
const cache = new Map<StandardFonts, Promise<PDFFont>>()

/** Fonte padrão carregada só para medir textos (as mesmas medidas usadas ao salvar). */
export function metricsFont(style: FontStyle): Promise<PDFFont> {
  const key = standardFontFor(style)
  let font = cache.get(key)
  if (!font) {
    measureDoc ??= PDFDocument.create()
    font = measureDoc.then((d) => d.embedFont(key))
    cache.set(key, font)
  }
  return font
}

/** Troca caracteres que a fonte padrão (WinAnsi) não tem. */
export function safeText(font: PDFFont, text: string): string {
  const supported = new Set(font.getCharacterSet())
  return Array.from(text)
    .map((ch) => (ch === '\n' || supported.has(ch.codePointAt(0)!) ? ch : '?'))
    .join('')
}
