// Copia para public/ocr os arquivos do reconhecimento de texto (OCR), para o
// aplicativo funcionar sem internet. Roda antes do dev e do build.
import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

const out = 'public/ocr'
mkdirSync(join(out, 'core'), { recursive: true })
mkdirSync(join(out, 'lang'), { recursive: true })
const copy = (from, to) => {
  if (!existsSync(to)) copyFileSync(from, to)
}
copy('node_modules/tesseract.js/dist/worker.min.js', join(out, 'worker.min.js'))
for (const f of ['tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js']) {
  copy(join('node_modules/tesseract.js-core', f), join(out, 'core', f))
}
for (const lang of ['por', 'eng']) {
  copy(`node_modules/@tesseract.js-data/${lang}/4.0.0_best_int/${lang}.traineddata.gz`, join(out, 'lang', `${lang}.traineddata.gz`))
}
