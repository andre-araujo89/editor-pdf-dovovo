import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnnotationLayer, type DrawStyle, type PendingImage } from './components/AnnotationLayer'
import { FormLayer } from './components/FormLayer'
import { PageCanvas } from './components/PageCanvas'
import { RangeDialog } from './components/RangeDialog'
import { SearchPanel } from './components/SearchPanel'
import { SignatureDialog } from './components/SignatureDialog'
import { TextDialog } from './components/TextDialog'
import { Thumbnails } from './components/Thumbnails'
import logo from './assets/logo.svg'
import type { Annotation, LinkAnnotation, Pt, Tool } from './lib/annotations'
import {
  buildPdf,
  deletePages,
  movePage,
  newId,
  pagesFromSource,
  parsePageRange,
  rotatePages,
  type PageItem,
  type SourceFile,
} from './lib/document'
import { baseName, readFile } from './lib/files'
import { dirOf, filePaths, isDesktop, listenForOpenedFiles, saveFile, saveMany, setWindowTitle } from './lib/platform'
import { openForView, pageTextBoxes, type PdfDoc } from './lib/pdfjs'
import type { TextBox } from './lib/textSnap'
import { imagesToPdf, isImageFile, loadImageFile } from './lib/images'
import { printPdf } from './lib/print'
import { isEncrypted, protectPdf, unlockPdf, WrongPasswordError } from './lib/security'
import { AskPasswordDialog, ProtectDialog } from './components/PasswordDialog'
import { DecorDialog } from './components/DecorDialog'
import { ExportDialog, type ExportChoice } from './components/ExportDialog'
import { CompressDialog } from './components/CompressDialog'
import { CertSignDialog, type CertSignChoice } from './components/CertSignDialog'
import type { Quality } from './lib/compress'
import { DecorPreview } from './components/DecorPreview'
import { BookmarksPanel } from './components/BookmarksPanel'
import { readOutline, type Bookmark } from './lib/outline'
import { hasDecor, type Decor } from './lib/decor'
import { readForm, type FormInfo, type FormValue, type FormValues } from './lib/forms'

const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3]

type Dialog =
  | { kind: 'extract' }
  | { kind: 'split' }
  | { kind: 'signature' }
  | { kind: 'protect' }
  | { kind: 'decor' }
  | { kind: 'export' }
  | { kind: 'compress' }
  | { kind: 'cert-sign' }
  | { kind: 'crop'; pageId: string; crop: [number, number, number, number] }
  | { kind: 'new-link'; draft: LinkAnnotation }
  | { kind: 'bookmark'; existing?: Bookmark }
  | { kind: 'new-text'; type: 'text' | 'note'; pageId: string; at: Pt; rot: number }
  | { kind: 'edit-text'; ann: Annotation & { type: 'text' | 'note' } }
  | null

interface Snapshot {
  pages: PageItem[]
  annots: Annotation[]
}

const TOOLS: { tool: Tool; label: string; title: string }[] = [
  { tool: 'select', label: 'Selecionar', title: 'Selecionar e mover marcações' },
  { tool: 'edittext', label: 'Editar texto', title: 'Clique em qualquer texto da página para alterar o que está escrito' },
  { tool: 'highlight', label: 'Destacar', title: 'Destacar uma área' },
  { tool: 'underline', label: 'Sublinhar', title: 'Sublinhar' },
  { tool: 'strike', label: 'Riscar', title: 'Tachar (riscar)' },
  { tool: 'note', label: 'Nota', title: 'Nota de comentário' },
  { tool: 'text', label: 'Texto', title: 'Caixa de texto' },
  {
    tool: 'image',
    label: 'Imagem',
    title: 'Inserir imagem: escolha o arquivo e clique ou arraste na página',
  },
  {
    tool: 'whiteout',
    label: 'Cobrir',
    title: 'Caixa branca para cobrir conteúdo. O texto por baixo continua no arquivo.',
  },
  {
    tool: 'redact',
    label: 'Tarjar',
    title: 'Tarja preta: ao salvar, o texto, as imagens e os campos que estão embaixo são apagados do arquivo de vez',
  },
  { tool: 'stamp', label: 'Carimbo', title: 'Carimbo: escolha o modelo ao lado e clique (ou arraste) na página' },
  { tool: 'link', label: 'Link', title: 'Link: arraste sobre a área que vai ser clicável e informe o endereço ou a página' },
  {
    tool: 'crop',
    label: 'Recortar',
    title: 'Recortar: arraste sobre a parte da página que deve ficar. Um clique numa página recortada tira o recorte.',
  },
  { tool: 'ink', label: 'Caneta', title: 'Desenho à mão livre' },
  { tool: 'rect', label: 'Retângulo', title: 'Retângulo' },
  { tool: 'ellipse', label: 'Elipse', title: 'Elipse' },
  { tool: 'line', label: 'Linha', title: 'Linha' },
  { tool: 'arrow', label: 'Seta', title: 'Seta' },
]

const STAMPS: { text: string; color: string }[] = [
  { text: 'APROVADO', color: '#1b8a3a' },
  { text: 'REPROVADO', color: '#c62828' },
  { text: 'RECEBIDO', color: '#1e63d6' },
  { text: 'PAGO', color: '#1b8a3a' },
  { text: 'CONFIDENCIAL', color: '#c62828' },
  { text: 'CONFERE COM O ORIGINAL', color: '#1e63d6' },
  { text: 'CANCELADO', color: '#c62828' },
  { text: 'CÓPIA', color: '#555c66' },
  { text: 'RASCUNHO', color: '#555c66' },
]

const COLORS = ['#ffeb3b', '#4caf50', '#03a9f4', '#e53935', '#9c27b0', '#000000']
const HIGHLIGHTS: Tool[] = ['highlight']

export default function App() {
  const [sources, setSources] = useState<Map<string, SourceFile>>(new Map())
  const [docs, setDocs] = useState<Map<string, PdfDoc>>(new Map())
  const [snap, setSnap] = useState<Snapshot>({ pages: [], annots: [] })
  const { pages, annots } = snap
  const [history, setHistory] = useState<Snapshot[]>([])
  const [future, setFuture] = useState<Snapshot[]>([])
  const [tool, setTool] = useState<Tool>('select')
  const [style, setStyle] = useState<DrawStyle>({ color: '#e53935', width: 2, textSize: 14 })
  const [highlightColor, setHighlightColor] = useState('#ffeb3b')
  const [selectedAnn, setSelectedAnn] = useState<string | null>(null)
  const [pendingImage, setPendingImage] = useState<PendingImage | null>(null)
  const [forms, setForms] = useState<Map<string, FormInfo>>(new Map())
  /** Pasta do arquivo aberto (desktop), usada como sugestão ao salvar. */
  const [docDir, setDocDir] = useState<string | undefined>(undefined)
  const [formEdits, setFormEdits] = useState<Map<string, FormValues>>(new Map())

  function setFormValue(sourceId: string, field: string, value: FormValue) {
    setFormEdits((m) => new Map(m).set(sourceId, { ...m.get(sourceId), [field]: value }))
  }
  const imageInput = useRef<HTMLInputElement>(null)
  const textCache = useRef(new Map<string, Promise<TextBox[]>>())
  const loaders = useRef(new Map<string, () => Promise<TextBox[]>>())

  /** Função estável que carrega (uma vez) o texto de uma página de origem. */
  function textLoader(sourceId: string, index: number): () => Promise<TextBox[]> {
    const key = `${sourceId}:${index}`
    let fn = loaders.current.get(key)
    if (!fn) {
      fn = () => {
        let pr = textCache.current.get(key)
        if (!pr) {
          const doc = docs.get(sourceId)
          pr = doc ? pageTextBoxes(doc, index) : Promise.resolve([])
          textCache.current.set(key, pr)
        }
        return pr
      }
      loaders.current.set(key, fn)
    }
    return fn
  }
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [anchor, setAnchor] = useState<string | null>(null)
  const [current, setCurrent] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [title, setTitle] = useState('documento')
  const [showSearch, setShowSearch] = useState(false)
  const [dialog, setDialog] = useState<Dialog>(null)
  const [stampIdx, setStampIdx] = useState(0)
  const [stampDate, setStampDate] = useState(true)
  const [today] = useState(() => new Date().toLocaleDateString('pt-BR'))
  const stamp = useMemo(
    () => ({ ...STAMPS[stampIdx], text: STAMPS[stampIdx].text + (stampDate ? ' ' + today : '') }),
    [stampIdx, stampDate, today],
  )
  // Senha que o PDF salvo vai pedir para abrir (null = sem senha).
  const [savePassword, setSavePassword] = useState<string | null>(null)
  // Cabeçalho, rodapé, números e marca d'água (null = nada).
  const [decor, setDecor] = useState<Decor | null>(null)
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([])
  const [sideTab, setSideTab] = useState<'pages' | 'bookmarks'>('pages')
  const [askPw, setAskPw] = useState<{ fileName: string; wrong: boolean; resolve: (pw: string | null) => void } | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const openInput = useRef<HTMLInputElement>(null)
  const insertInput = useRef<HTMLInputElement>(null)
  const viewRef = useRef<HTMLDivElement>(null)
  const pageRefs = useRef(new Map<string, HTMLDivElement>())

  const hasDoc = pages.length > 0

  /** Aplica uma mudança guardando o estado anterior para Desfazer. */
  const change = useCallback(
    (next: Partial<Snapshot>) => {
      setHistory((h) => [...h.slice(-99), snap])
      setFuture([])
      setSnap({ ...snap, ...next })
    },
    [snap],
  )
  const commit = useCallback((next: PageItem[]) => change({ pages: next }), [change])

  const undo = useCallback(() => {
    if (history.length === 0) return
    setFuture((f) => [snap, ...f])
    setSnap(history[history.length - 1])
    setHistory((h) => h.slice(0, -1))
  }, [history, snap])

  const redo = useCallback(() => {
    if (future.length === 0) return
    setHistory((h) => [...h, snap])
    setSnap(future[0])
    setFuture((f) => f.slice(1))
  }, [future, snap])

  const addAnn = useCallback((ann: Annotation) => change({ annots: [...annots, ann] }), [change, annots])
  const updateAnn = useCallback((ann: Annotation) => change({ annots: annots.map((a) => (a.id === ann.id ? ann : a)) }), [change, annots])
  const deleteAnn = useCallback(
    (id: string) => {
      change({ annots: annots.filter((a) => a.id !== id) })
      setSelectedAnn(null)
    },
    [change, annots],
  )
  const drawStyle = HIGHLIGHTS.includes(tool) ? { ...style, color: highlightColor } : style

  async function loadFiles(files: File[]): Promise<{ srcs: SourceFile[]; views: [string, PdfDoc][]; infos: [string, FormInfo][] }> {
    const srcs: SourceFile[] = []
    const views: [string, PdfDoc][] = []
    const infos: [string, FormInfo][] = []
    for (const file of files) {
      try {
        let bytes = await readFile(file)
        let password: string | undefined
        if (await isEncrypted(bytes)) {
          const unlocked = await unlockWithPrompt(bytes, file.name)
          if (!unlocked) {
            setStatus(`"${file.name}" não foi aberto: falta a senha.`)
            continue
          }
          ;({ bytes, password } = unlocked)
        }
        const view = await openForView(bytes)
        const src: SourceFile = {
          id: newId('src'),
          name: file.name,
          bytes,
          pageCount: view.numPages,
          password,
        }
        srcs.push(src)
        views.push([src.id, view])
        const info = await readForm(bytes).catch(() => null)
        if (info && info.widgets.length) infos.push([src.id, info])
      } catch {
        setStatus(`Não foi possível abrir "${file.name}". O arquivo pode estar danificado ou protegido por senha.`)
      }
    }
    return { srcs, views, infos }
  }

  /** Destrava um PDF protegido, pedindo a senha quando precisa. Null se a pessoa desistir. */
  async function unlockWithPrompt(bytes: Uint8Array, fileName: string): Promise<{ bytes: Uint8Array; password?: string } | null> {
    try {
      return { bytes: await unlockPdf(bytes) }
    } catch (e) {
      if (!(e instanceof WrongPasswordError)) throw e
    }
    let wrong = false
    for (;;) {
      const pw = await new Promise<string | null>((resolve) => setAskPw({ fileName, wrong, resolve }))
      setAskPw(null)
      if (pw === null) return null
      try {
        return { bytes: await unlockPdf(bytes, pw), password: pw }
      } catch (e) {
        if (!(e instanceof WrongPasswordError)) throw e
        wrong = true
      }
    }
  }

  async function openFiles(files: File[], mode: 'replace' | 'append') {
    // Imagens seguidas viram um PDF com uma página por imagem.
    const pdfs: File[] = []
    let imgs: File[] = []
    const flush = async () => {
      if (imgs.length) pdfs.push(await imagesToPdf(imgs))
      imgs = []
    }
    for (const f of files) {
      if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) {
        await flush()
        pdfs.push(f)
      } else if (isImageFile(f)) imgs.push(f)
    }
    try {
      await flush()
    } catch {
      setStatus('Não foi possível abrir uma das imagens.')
    }
    if (pdfs.length === 0) return
    setStatus('Abrindo…')
    const { srcs, views, infos } = await loadFiles(pdfs)
    if (srcs.length === 0) return
    const newPages = srcs.flatMap(pagesFromSource)
    // Marcadores que os arquivos já tinham, ligados às páginas novas.
    const newBookmarks: Bookmark[] = []
    for (const [id, view] of views) {
      const srcPages = newPages.filter((pg) => pg.sourceId === id)
      for (const o of await readOutline(view)) {
        const pg = srcPages[o.pageIndex]
        if (pg) newBookmarks.push({ id: newId('bm'), title: o.title, pageId: pg.id, level: o.level })
      }
    }
    if (mode === 'replace' || !hasDoc) {
      docs.forEach((d) => void d.loadingTask.destroy())
      setSources(new Map(srcs.map((s) => [s.id, s])))
      setDocs(new Map(views))
      setForms(new Map(infos))
      const path = filePaths.get(pdfs[0])
      setDocDir(path ? dirOf(path) : undefined)
      setFormEdits(new Map())
      setSavePassword(srcs[0].password ?? null)
      setDecor(null)
      setBookmarks(newBookmarks)
      setSnap({ pages: newPages, annots: [] })
      setSelectedAnn(null)
      setHistory([])
      setFuture([])
      setSelected(new Set())
      setCurrent(0)
      setTitle(baseName(srcs[0].name) + (srcs.length > 1 ? '-mesclado' : ''))
    } else {
      setBookmarks((b) => [...b, ...newBookmarks])
      setSources((m) => new Map([...m, ...srcs.map((s) => [s.id, s] as const)]))
      setDocs((m) => new Map([...m, ...views]))
      setForms((m) => new Map([...m, ...infos]))
      // Insere depois da página atual.
      const at = Math.min(current + 1, pages.length)
      commit([...pages.slice(0, at), ...newPages, ...pages.slice(at)])
    }
    const fieldCount = infos.reduce((n, [, f]) => n + f.widgets.length, 0)
    setStatus(
      `${srcs.length} arquivo(s) aberto(s), ${newPages.length} página(s).` +
        (fieldCount ? ` Este documento tem ${fieldCount} campo(s) de formulário: clique neles para preencher.` : ''),
    )
  }

  const targetIds = useMemo(() => {
    if (selected.size > 0) return selected
    const p = pages[current]
    return new Set(p ? [p.id] : [])
  }, [selected, pages, current])

  const rotate = useCallback((delta: number) => commit(rotatePages(pages, targetIds, delta)), [commit, pages, targetIds])

  const remove = useCallback(() => {
    if (targetIds.size === 0) return
    if (targetIds.size >= pages.length) {
      setStatus('Um PDF precisa de pelo menos uma página.')
      return
    }
    commit(deletePages(pages, targetIds))
    setSelected(new Set())
    setCurrent((c) => Math.min(c, pages.length - targetIds.size - 1))
  }, [commit, pages, targetIds])

  const save = useCallback(async () => {
    if (!hasDoc) return
    setStatus('Gerando PDF…')
    try {
      const bytes = await protectPdf(await buildPdf(pages, sources, annots, formEdits, decor, bookmarks), savePassword)
      const where = await saveFile(bytes, `${title}.pdf`, docDir)
      const lock = savePassword ? ' (protegido com senha)' : ''
      setStatus(where === null ? null : isDesktop ? `PDF salvo em ${where}${lock}` : `PDF salvo${lock}.`)
    } catch (e) {
      setStatus(`Erro ao salvar: ${(e as Error).message}`)
    }
  }, [hasDoc, pages, sources, annots, formEdits, title, docDir, savePassword, decor, bookmarks])

  const [ocrBusy, setOcrBusy] = useState(false)

  /** Reconhece o texto das páginas escaneadas (sem texto) e grava o texto invisível nos arquivos abertos. */
  async function recognizeText() {
    if (!hasDoc || ocrBusy) return
    setOcrBusy(true)
    try {
      const { pageHasText, recognizePage, addInvisibleText } = await import('./lib/ocr')
      setStatus('Procurando páginas escaneadas…')
      const todo: PageItem[] = []
      for (const p of pages) {
        const doc = docs.get(p.sourceId)
        if (
          doc &&
          !todo.some((t) => t.sourceId === p.sourceId && t.sourceIndex === p.sourceIndex) &&
          !(await pageHasText(doc, p.sourceIndex))
        )
          todo.push(p)
      }
      if (!todo.length) {
        setStatus('Todas as páginas já têm texto: não há o que reconhecer.')
        return
      }
      const { PDFDocument } = await import('@cantoo/pdf-lib')
      const updated = new Map<string, Uint8Array>()
      let done = 0
      let found = 0
      for (const sourceId of new Set(todo.map((t) => t.sourceId))) {
        const src = sources.get(sourceId)
        const view = docs.get(sourceId)
        if (!src || !view) continue
        const pdf = await PDFDocument.load(src.bytes)
        const fonts = new Map()
        for (const t of todo.filter((x) => x.sourceId === sourceId)) {
          done++
          setStatus(`Reconhecendo texto: página ${pages.indexOf(t) + 1} (${done} de ${todo.length})…`)
          const words = await recognizePage(view, t.sourceIndex)
          found += words.length
          await addInvisibleText(pdf, t.sourceIndex, words, fonts)
        }
        updated.set(sourceId, await pdf.save())
      }
      // Troca os arquivos abertos pelas versões com texto (marcações e páginas continuam iguais).
      const views = await Promise.all([...updated].map(async ([id, bytes]) => [id, await openForView(bytes)] as const))
      setSources((m) => new Map([...m].map(([id, s]) => [id, updated.has(id) ? { ...s, bytes: updated.get(id)! } : s])))
      setDocs((m) => {
        const next = new Map(m)
        for (const [id, v] of views) {
          void next.get(id)?.loadingTask.destroy()
          next.set(id, v)
        }
        return next
      })
      for (const key of [...textCache.current.keys()]) if (updated.has(key.split(':')[0])) textCache.current.delete(key)
      for (const key of [...loaders.current.keys()]) if (updated.has(key.split(':')[0])) loaders.current.delete(key)
      setStatus(
        `Texto reconhecido em ${todo.length} página(s), ${found} palavra(s). Agora dá para buscar e copiar o texto; salve para guardar.`,
      )
    } catch (e) {
      setStatus(`Erro ao reconhecer o texto: ${(e as Error).message}`)
    } finally {
      setOcrBusy(false)
    }
  }

  async function certSign(c: CertSignChoice) {
    if (!hasDoc) return
    setStatus('Assinando…')
    try {
      const pdf = await buildPdf(pages, sources, annots, formEdits, decor, bookmarks)
      const { signWithCertificate } = await import('./lib/digitalSign')
      let visible: { pageIndex: number; rect: [number, number, number, number] } | undefined
      if (c.visible) {
        // Selo no canto inferior direito da área visível da página atual.
        const { PDFDocument } = await import('@cantoo/pdf-lib')
        const box = (await PDFDocument.load(pdf)).getPage(current).getCropBox()
        const x1 = box.x + box.width - 24
        const y0 = box.y + 24
        visible = { pageIndex: current, rect: [x1 - 210, y0, x1, y0 + 62] }
      }
      const signed = await signWithCertificate(pdf, c.p12, c.password, { reason: c.reason, location: c.location, visible })
      const where = await saveFile(signed, `${title}-assinado.pdf`, docDir)
      setStatus(
        where === null
          ? null
          : `Documento assinado digitalmente${isDesktop ? ` e salvo em ${where}` : ''}. Não altere o arquivo assinado: qualquer mudança invalida a assinatura.`,
      )
    } catch (e) {
      setStatus(`Erro ao assinar: ${(e as Error).message}`)
    }
  }

  async function compressDoc(q: Quality) {
    if (!hasDoc) return
    setStatus('Reduzindo o tamanho…')
    try {
      const original = await buildPdf(pages, sources, annots, formEdits, decor, bookmarks)
      const { compressPdf } = await import('./lib/compress')
      const small = await protectPdf(
        await compressPdf(original, q, (done, total) => setStatus(`Reduzindo o tamanho: imagem ${Math.min(done + 1, total)} de ${total}…`)),
        savePassword,
      )
      const where = await saveFile(small, `${title}-reduzido.pdf`, docDir)
      const mb = (n: number) => (n / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + ' MB'
      if (where !== null)
        setStatus(
          small.length < original.length * 0.98
            ? `Arquivo reduzido de ${mb(original.length)} para ${mb(small.length)}${isDesktop ? ` e salvo em ${where}` : ''}.`
            : `Este arquivo já estava compacto (${mb(small.length)}); a cópia foi salva assim mesmo.`,
        )
      else setStatus(null)
    } catch (e) {
      setStatus(`Erro ao reduzir: ${(e as Error).message}`)
    }
  }

  async function exportDoc(choice: ExportChoice) {
    if (!hasDoc) return
    setStatus('Preparando a exportação…')
    try {
      const pdf = await buildPdf(pages, sources, annots, formEdits, decor, bookmarks)
      const { exportDocx, exportImages } = await import('./lib/export')
      const progress = (done: number, total: number) => setStatus(`Exportando: página ${done + 1} de ${total}…`)
      if (choice.kind === 'docx') {
        const bytes = await exportDocx(pdf, progress)
        const where = await saveFile(bytes, `${title}.docx`, docDir, {
          label: 'Documento do Word',
          ext: 'docx',
          mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        })
        setStatus(where === null ? null : isDesktop ? `Documento do Word salvo em ${where}` : 'Documento do Word salvo.')
      } else {
        const files = await exportImages(pdf, title, choice.format, choice.dpi, progress)
        const where = await saveMany(files)
        setStatus(where === null ? null : `${files.length} imagem(ns) salva(s)${isDesktop ? ` em ${where}` : ''}.`)
      }
    } catch (e) {
      setStatus(`Erro ao exportar: ${(e as Error).message}`)
    }
  }

  const print = useCallback(async () => {
    if (!hasDoc) return
    setStatus('Preparando a impressão…')
    try {
      await printPdf(await buildPdf(pages, sources, annots, formEdits, decor, bookmarks), (done, total) =>
        setStatus(`Preparando a impressão… página ${Math.min(done + 1, total)} de ${total}`),
      )
      setStatus(null)
    } catch (e) {
      setStatus(`Erro ao imprimir: ${(e as Error).message}`)
    }
  }, [hasDoc, pages, sources, annots, formEdits, decor, bookmarks])

  const goTo = useCallback(
    (index: number) => {
      const p = pages[index]
      if (!p) return
      setCurrent(index)
      pageRefs.current.get(p.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    },
    [pages],
  )

  function select(id: string, mode: 'single' | 'toggle' | 'range') {
    if (mode === 'single') {
      setSelected(new Set([id]))
      setAnchor(id)
    } else if (mode === 'toggle') {
      setSelected((s) => {
        const n = new Set(s)
        if (n.has(id)) n.delete(id)
        else n.add(id)
        return n
      })
      setAnchor(id)
    } else {
      const a = pages.findIndex((p) => p.id === (anchor ?? id))
      const b = pages.findIndex((p) => p.id === id)
      const [lo, hi] = a < b ? [a, b] : [b, a]
      setSelected(new Set(pages.slice(lo, hi + 1).map((p) => p.id)))
    }
  }

  function selectionRange(): string {
    const idx = pages.map((p, i) => (selected.has(p.id) ? i + 1 : 0)).filter(Boolean)
    return idx.length ? idx.join(', ') : String(current + 1)
  }

  // Nome do arquivo no título da janela e na barra de tarefas.
  useEffect(() => {
    setWindowTitle(hasDoc ? `${title}.pdf - Rubrica` : 'Rubrica')
  }, [hasDoc, title])

  // Atualiza a página atual conforme a rolagem.
  useEffect(() => {
    const root = viewRef.current
    if (!root) return
    const obs = new IntersectionObserver(
      (entries) => {
        const best = entries.filter((e) => e.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0]
        if (best) {
          const i = pages.findIndex((p) => p.id === (best.target as HTMLElement).dataset.page)
          if (i >= 0) setCurrent(i)
        }
      },
      { root, threshold: [0.25, 0.5, 0.75] },
    )
    pageRefs.current.forEach((el) => obs.observe(el))
    return () => obs.disconnect()
  }, [pages, zoom])

  // Arquivos usados para abrir o app (dois cliques num PDF ou "Abrir com").
  const openRef = useRef(openFiles)
  useEffect(() => {
    openRef.current = openFiles
  })
  useEffect(() => {
    let stop = () => {}
    let cancelled = false
    void listenForOpenedFiles((files) => void openRef.current(files, 'replace')).then((un) => {
      if (cancelled) un()
      else stop = un
    })
    return () => {
      cancelled = true
      stop()
    }
  }, [])

  // Atalhos de teclado.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const mod = e.ctrlKey || e.metaKey
      const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement
      if (mod && e.key.toLowerCase() === 'o') {
        e.preventDefault()
        openInput.current?.click()
      } else if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault()
        void save()
      } else if (mod && e.key.toLowerCase() === 'p') {
        e.preventDefault()
        void print()
      } else if (mod && e.key.toLowerCase() === 'f' && hasDoc) {
        e.preventDefault()
        setShowSearch(true)
      } else if (mod && e.key.toLowerCase() === 'z' && !typing) {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
      } else if (mod && e.key.toLowerCase() === 'y' && !typing) {
        e.preventDefault()
        redo()
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && !typing && hasDoc && !dialog) {
        if (selectedAnn) deleteAnn(selectedAnn)
        else if (e.key === 'Delete') remove()
      } else if (e.key === 'Escape' && !dialog) {
        setTool('select')
        setSelectedAnn(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [save, print, undo, redo, remove, deleteAnn, selectedAnn, hasDoc, dialog])

  const zoomIndex = ZOOMS.indexOf(zoom)

  return (
    <div
      className={`app${dragging ? ' dragging' : ''}`}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault()
          setDragging(true)
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false)
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        setDragging(false)
        void openFiles(Array.from(e.dataTransfer.files), hasDoc ? 'append' : 'replace')
      }}
    >
      <header className="toolbar">
        <span className="brand">
          <img src={logo} alt="" />
          Rubrica
        </span>
        <div className="group">
          <button onClick={() => openInput.current?.click()} title="Abrir (Ctrl+O)">
            Abrir
          </button>
          <button onClick={() => void save()} disabled={!hasDoc} title="Salvar uma cópia (Ctrl+S)">
            Salvar
          </button>
          <button onClick={() => void print()} disabled={!hasDoc} title="Imprimir (Ctrl+P)">
            Imprimir
          </button>
          <button
            className={savePassword ? 'on' : undefined}
            onClick={() => setDialog({ kind: 'protect' })}
            disabled={!hasDoc}
            title={
              savePassword ? 'O PDF salvo vai pedir senha para abrir. Clique para trocar ou remover.' : 'Proteger o PDF salvo com senha'
            }
          >
            {savePassword ? 'Protegido' : 'Senha'}
          </button>
        </div>
        <div className="group">
          <button onClick={() => insertInput.current?.click()} disabled={!hasDoc} title="Juntar outro PDF depois da página atual">
            Juntar PDF
          </button>
          <button onClick={() => setDialog({ kind: 'extract' })} disabled={!hasDoc} title="Salvar páginas escolhidas num novo PDF">
            Extrair páginas
          </button>
          <button onClick={() => setDialog({ kind: 'split' })} disabled={!hasDoc} title="Dividir em vários PDFs">
            Dividir
          </button>
          <button
            className={hasDecor(decor) ? 'on' : undefined}
            onClick={() => setDialog({ kind: 'decor' })}
            disabled={!hasDoc}
            title="Cabeçalho, rodapé, números de página e marca d'água"
          >
            Cabeçalho e rodapé
          </button>
          <button
            onClick={() => void recognizeText()}
            disabled={!hasDoc || ocrBusy}
            title="Reconhecer o texto de páginas escaneadas (OCR), para buscar e copiar"
          >
            {ocrBusy ? 'Reconhecendo…' : 'Reconhecer texto'}
          </button>
          <button onClick={() => setDialog({ kind: 'export' })} disabled={!hasDoc} title="Exportar para Word ou como imagens">
            Exportar
          </button>
          <button onClick={() => setDialog({ kind: 'compress' })} disabled={!hasDoc} title="Salvar uma cópia menor do PDF">
            Reduzir tamanho
          </button>
        </div>
        <div className="group">
          <button onClick={() => rotate(-90)} disabled={!hasDoc} title="Girar para a esquerda">
            ⟲
          </button>
          <button onClick={() => rotate(90)} disabled={!hasDoc} title="Girar para a direita">
            ⟳
          </button>
          <button onClick={remove} disabled={!hasDoc} title="Excluir páginas (Delete)">
            Excluir
          </button>
          <button onClick={undo} disabled={history.length === 0} title="Desfazer (Ctrl+Z)">
            Desfazer
          </button>
          <button onClick={redo} disabled={future.length === 0} title="Refazer (Ctrl+Y)">
            Refazer
          </button>
        </div>
        <div className="group">
          <button onClick={() => setZoom(ZOOMS[Math.max(0, zoomIndex - 1)])} disabled={!hasDoc || zoomIndex <= 0} title="Diminuir zoom">
            −
          </button>
          <span className="zoom">{Math.round(zoom * 100)}%</span>
          <button
            onClick={() => setZoom(ZOOMS[Math.min(ZOOMS.length - 1, zoomIndex + 1)])}
            disabled={!hasDoc || zoomIndex >= ZOOMS.length - 1}
            title="Aumentar zoom"
          >
            +
          </button>
        </div>
        <div className="group">
          <button onClick={() => setShowSearch((s) => !s)} disabled={!hasDoc} title="Buscar (Ctrl+F)">
            Buscar
          </button>
          {hasDoc && (
            <span className="pager">
              Página{' '}
              <input
                type="number"
                min={1}
                max={pages.length}
                value={current + 1}
                onChange={(e) => goTo(Number(e.target.value) - 1)}
                aria-label="Página atual"
              />{' '}
              de {pages.length}
            </span>
          )}
        </div>
        <input
          ref={openInput}
          type="file"
          accept="application/pdf,.pdf,image/*"
          multiple
          hidden
          onChange={(e) => {
            void openFiles(Array.from(e.target.files ?? []), 'replace')
            e.target.value = ''
          }}
        />
        <input
          ref={imageInput}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (!file) return
            loadImageFile(file)
              .then((img) => {
                setPendingImage(img)
                setTool('image')
                setStatus('Clique na página para colocar a imagem, ou arraste para escolher o tamanho.')
              })
              .catch(() => setStatus(`Não foi possível abrir a imagem "${file.name}".`))
          }}
        />
        <input
          ref={insertInput}
          type="file"
          accept="application/pdf,.pdf,image/*"
          multiple
          hidden
          onChange={(e) => {
            void openFiles(Array.from(e.target.files ?? []), 'append')
            e.target.value = ''
          }}
        />
      </header>
      {hasDoc && (
        <div className="toolbar tools" role="toolbar" aria-label="Comentários e desenho">
          <div className="segmented">
            {TOOLS.map((t) => (
              <button
                key={t.tool}
                className={tool === t.tool ? 'active' : ''}
                aria-pressed={tool === t.tool}
                title={t.title}
                onClick={() => {
                  setSelectedAnn(null)
                  if (t.tool === 'image') imageInput.current?.click()
                  else setTool(t.tool)
                }}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="group">
            <span className="muted">Cor</span>
            {COLORS.map((c) => {
              const current = HIGHLIGHTS.includes(tool) ? highlightColor : style.color
              return (
                <button
                  key={c}
                  className={`swatch${current === c ? ' active' : ''}`}
                  style={{ background: c }}
                  aria-label={`Cor ${c}`}
                  onClick={() => {
                    if (HIGHLIGHTS.includes(tool)) setHighlightColor(c)
                    else setStyle({ ...style, color: c })
                    const sel = annots.find((a) => a.id === selectedAnn)
                    if (sel) updateAnn({ ...sel, color: c })
                  }}
                />
              )
            })}
          </div>
          <label className="group" title="Modelo do carimbo">
            <span className="muted">Carimbo</span>
            <select
              value={stampIdx}
              onChange={(e) => {
                setStampIdx(Number(e.target.value))
                setTool('stamp')
              }}
            >
              {STAMPS.map((st, i) => (
                <option key={st.text} value={i}>
                  {st.text}
                </option>
              ))}
            </select>
            <label className="muted" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <input type="checkbox" checked={stampDate} onChange={(e) => setStampDate(e.target.checked)} /> com data
            </label>
          </label>
          <label className="group">
            <span className="muted">Espessura</span>
            <select value={style.width} onChange={(e) => setStyle({ ...style, width: Number(e.target.value) })}>
              {[1, 2, 3, 5, 8].map((w) => (
                <option key={w} value={w}>
                  {w} pt
                </option>
              ))}
            </select>
          </label>
          <label className="group">
            <span className="muted">Fonte</span>
            <select value={style.textSize} onChange={(e) => setStyle({ ...style, textSize: Number(e.target.value) })}>
              {[8, 10, 12, 14, 18, 24, 32, 48].map((w) => (
                <option key={w} value={w}>
                  {w}
                </option>
              ))}
            </select>
          </label>
          <button className="primary" onClick={() => setDialog({ kind: 'signature' })} title="Assinar o documento">
            Assinar
          </button>
          <button
            onClick={() =>
              savePassword
                ? setStatus('Para assinar com certificado, tire antes a senha do documento (botão Protegido).')
                : setDialog({ kind: 'cert-sign' })
            }
            title="Assinatura digital com certificado A1 (.pfx/.p12), como e-CPF e e-CNPJ"
          >
            Certificado digital
          </button>
          {selectedAnn && (
            <button className="danger" onClick={() => deleteAnn(selectedAnn)} title="Excluir marcação (Delete)">
              Excluir marcação
            </button>
          )}
        </div>
      )}

      {hasDoc ? (
        <main className="workspace">
          <aside className="sidebar">
            <div className="side-tabs" role="tablist">
              <button role="tab" className={sideTab === 'pages' ? 'active' : undefined} onClick={() => setSideTab('pages')}>
                Páginas
              </button>
              <button role="tab" className={sideTab === 'bookmarks' ? 'active' : undefined} onClick={() => setSideTab('bookmarks')}>
                Marcadores
              </button>
            </div>
            {sideTab === 'bookmarks' && (
              <BookmarksPanel
                bookmarks={bookmarks}
                pageIndex={new Map(pages.map((pg, i) => [pg.id, i]))}
                onGo={goTo}
                onAdd={() => setDialog({ kind: 'bookmark' })}
                onRename={(b) => setDialog({ kind: 'bookmark', existing: b })}
                onDelete={(id) => setBookmarks((list) => list.filter((b) => b.id !== id))}
                onIndent={(id, delta) =>
                  setBookmarks((list) =>
                    list.map((b, i) =>
                      b.id === id ? { ...b, level: Math.max(0, Math.min(b.level + delta, i > 0 ? list[i - 1].level + 1 : 0)) } : b,
                    ),
                  )
                }
              />
            )}
            {sideTab === 'pages' && (
              <Thumbnails
                pages={pages}
                docs={docs}
                selected={selected}
                current={current}
                onSelect={select}
                onOpen={goTo}
                onMove={(from, to) => {
                  commit(movePage(pages, from, to))
                  setCurrent(to)
                }}
              />
            )}
          </aside>
          <section
            className="viewer"
            ref={viewRef}
            onPointerDown={(e) => {
              if (!(e.target as Element).closest('.ann')) setSelectedAnn(null)
            }}
          >
            {pages.map((p) => {
              const doc = docs.get(p.sourceId)
              return (
                <div
                  key={p.id}
                  data-page={p.id}
                  className="page"
                  ref={(el) => {
                    if (el) pageRefs.current.set(p.id, el)
                    else pageRefs.current.delete(p.id)
                  }}
                >
                  {doc && (
                    <PageCanvas doc={doc} sourceIndex={p.sourceIndex} rotation={p.rotation} crop={p.crop} scale={zoom * 1.25}>
                      {(vp) => (
                        <>
                          {hasDecor(decor) && <DecorPreview viewport={vp} decor={decor} index={pages.indexOf(p)} total={pages.length} />}
                          <AnnotationLayer
                            viewport={vp}
                            pageId={p.id}
                            annotations={annots.filter((a) => a.pageId === p.id)}
                            tool={tool}
                            style={drawStyle}
                            selectedId={selectedAnn}
                            onAdd={(ann) => {
                              addAnn(ann)
                              if (ann.type === 'image') {
                                setPendingImage(null)
                                setStatus(null)
                                setTool('select')
                                setSelectedAnn(ann.id)
                              }
                            }}
                            pendingImage={tool === 'image' ? pendingImage : null}
                            stamp={stamp}
                            onRequestLink={(draft) => setDialog({ kind: 'new-link', draft })}
                            onCrop={(a, b) =>
                              a === b
                                ? p.crop &&
                                  (commit(pages.map((pg) => (pg.id === p.id ? { ...pg, crop: undefined } : pg))),
                                  setStatus('Recorte tirado desta página.'))
                                : setDialog({
                                    kind: 'crop',
                                    pageId: p.id,
                                    crop: [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])],
                                  })
                            }
                            loadTextBoxes={textLoader(p.sourceId, p.sourceIndex)}
                            onUpdate={updateAnn}
                            onDelete={deleteAnn}
                            onSelect={setSelectedAnn}
                            onRequestText={(type, at, rot) => setDialog({ kind: 'new-text', type, pageId: p.id, at, rot })}
                            onEdit={(ann) => {
                              if (ann.type === 'text' || ann.type === 'note') setDialog({ kind: 'edit-text', ann })
                            }}
                          />
                          {forms.has(p.sourceId) && (
                            <FormLayer
                              viewport={vp}
                              group={p.id}
                              widgets={forms.get(p.sourceId)!.widgets.filter((w) => w.sourceIndex === p.sourceIndex)}
                              values={{
                                ...forms.get(p.sourceId)!.values,
                                ...formEdits.get(p.sourceId),
                              }}
                              onChange={(field, value) => setFormValue(p.sourceId, field, value)}
                            />
                          )}
                        </>
                      )}
                    </PageCanvas>
                  )}
                </div>
              )
            })}
          </section>
          {showSearch && <SearchPanel pages={pages} docs={docs} onGo={goTo} onClose={() => setShowSearch(false)} />}
        </main>
      ) : (
        <main className="empty">
          <div>
            <h1>Abra um PDF para começar</h1>
            <p>
              Arraste PDFs ou fotos (JPG, PNG…) para cá, ou clique em Abrir. Vários arquivos de uma vez viram um só documento; cada foto
              vira uma página.
            </p>
            <button className="primary" onClick={() => openInput.current?.click()}>
              Abrir PDF
            </button>
          </div>
        </main>
      )}

      {status && (
        <footer className="status" onClick={() => setStatus(null)}>
          {status}
        </footer>
      )}

      {dialog?.kind === 'extract' && (
        <RangeDialog
          title="Extrair páginas"
          description='Quais páginas vão para o novo PDF? Ex.: "1-3, 5, 8-".'
          initial={selectionRange()}
          confirmLabel="Extrair e salvar"
          onCancel={() => setDialog(null)}
          onConfirm={(value) => {
            try {
              const picked = parsePageRange(value, pages.length).map((i) => pages[i])
              void buildPdf(picked, sources, annots, formEdits, decor, bookmarks)
                .then((b) => protectPdf(b, savePassword))
                .then((b) => saveFile(b, `${title}-paginas.pdf`, docDir))
                .then((where) => where && setStatus('Páginas extraídas e salvas.'))
              setDialog(null)
              return null
            } catch (e) {
              return (e as Error).message
            }
          }}
        />
      )}

      {dialog?.kind === 'split' && (
        <RangeDialog
          title="Dividir PDF"
          description="Dividir a cada quantas páginas? Cada parte é salva como um arquivo separado."
          initial="1"
          confirmLabel="Dividir e salvar"
          onCancel={() => setDialog(null)}
          onConfirm={(value) => {
            const n = Number(value)
            if (!Number.isInteger(n) || n < 1) return 'Digite um número inteiro a partir de 1.'
            const parts: PageItem[][] = []
            for (let i = 0; i < pages.length; i += n) parts.push(pages.slice(i, i + n))
            void (async () => {
              const files = []
              for (let i = 0; i < parts.length; i++) {
                files.push({
                  name: `${title}-parte${i + 1}.pdf`,
                  bytes: await protectPdf(await buildPdf(parts[i], sources, annots, formEdits, decor, bookmarks), savePassword),
                })
              }
              const where = await saveMany(files)
              if (where) setStatus(`${parts.length} arquivo(s) salvo(s)${isDesktop ? ` em ${where}` : ''}.`)
            })()
            setDialog(null)
            return null
          }}
        />
      )}
      {dialog?.kind === 'bookmark' && (
        <RangeDialog
          title={dialog.existing ? 'Renomear marcador' : `Marcador da página ${current + 1}`}
          description="Nome do marcador, como aparece no índice lateral."
          initial={dialog.existing?.title ?? ''}
          confirmLabel={dialog.existing ? 'Renomear' : 'Adicionar'}
          onCancel={() => setDialog(null)}
          onConfirm={(value) => {
            const title = value.trim()
            if (!title) return 'Digite um nome.'
            const ex = dialog.existing
            if (ex) setBookmarks((list) => list.map((b) => (b.id === ex.id ? { ...b, title } : b)))
            else {
              const pg = pages[current]
              const order = new Map(pages.map((p, i) => [p.id, i]))
              setBookmarks((list) => {
                // Entra na posição da página, depois dos marcadores das páginas anteriores.
                const at = list.findIndex((b) => (order.get(b.pageId) ?? -1) > current)
                const item = { id: newId('bm'), title, pageId: pg.id, level: 0 }
                return at < 0 ? [...list, item] : [...list.slice(0, at), item, ...list.slice(at)]
              })
            }
            setDialog(null)
            return null
          }}
        />
      )}
      {dialog?.kind === 'new-link' && (
        <RangeDialog
          title="Link"
          description="Para onde o link leva? Digite um endereço da internet (ex.: www.gov.br) ou o número de uma página deste documento."
          initial=""
          confirmLabel="Criar link"
          onCancel={() => setDialog(null)}
          onConfirm={(value) => {
            const v = value.trim()
            if (!v) return 'Digite um endereço ou um número de página.'
            if (/^\d+$/.test(v)) {
              const n = Number(v)
              if (n < 1 || n > pages.length) return `Este documento tem páginas de 1 a ${pages.length}.`
              addAnn({ ...dialog.draft, targetPageId: pages[n - 1].id })
            } else {
              const url = /^[a-z][a-z0-9+.-]*:/i.test(v) ? v : /@/.test(v) && !v.includes('/') ? `mailto:${v}` : `https://${v}`
              addAnn({ ...dialog.draft, url })
            }
            setDialog(null)
            return null
          }}
        />
      )}
      {dialog?.kind === 'crop' && (
        <div className="backdrop" onClick={() => setDialog(null)}>
          <div className="dialog" role="dialog" aria-label="Recortar" onClick={(e) => e.stopPropagation()}>
            <h2>Recortar</h2>
            <p>Só a área marcada fica visível. O recorte pode ser desfeito com Ctrl+Z.</p>
            <div className="dialog-actions">
              <button onClick={() => setDialog(null)}>Cancelar</button>
              <button
                onClick={() => {
                  const c = dialog.crop
                  commit(pages.map((pg) => ({ ...pg, crop: c })))
                  setDialog(null)
                  setTool('select')
                }}
              >
                Todas as páginas
              </button>
              <button
                className="primary"
                autoFocus
                onClick={() => {
                  const c = dialog.crop
                  commit(pages.map((pg) => (pg.id === dialog.pageId ? { ...pg, crop: c } : pg)))
                  setDialog(null)
                  setTool('select')
                }}
              >
                Só esta página
              </button>
            </div>
          </div>
        </div>
      )}
      {dialog?.kind === 'cert-sign' && (
        <CertSignDialog
          pageNumber={current + 1}
          onCancel={() => setDialog(null)}
          onConfirm={(c) => {
            setDialog(null)
            void certSign(c)
          }}
        />
      )}
      {dialog?.kind === 'compress' && (
        <CompressDialog
          onCancel={() => setDialog(null)}
          onConfirm={(q) => {
            setDialog(null)
            void compressDoc(q)
          }}
        />
      )}
      {dialog?.kind === 'export' && (
        <ExportDialog
          onCancel={() => setDialog(null)}
          onConfirm={(choice) => {
            setDialog(null)
            void exportDoc(choice)
          }}
        />
      )}
      {dialog?.kind === 'decor' && (
        <DecorDialog
          initial={hasDecor(decor) ? decor : null}
          onCancel={() => setDialog(null)}
          onConfirm={(d) => {
            setDecor(hasDecor(d) ? d : null)
            setDialog(null)
            setStatus(
              hasDecor(d) ? 'Cabeçalho, rodapé e marca d’água aparecem nas páginas e entram no arquivo ao salvar ou imprimir.' : null,
            )
          }}
        />
      )}
      {dialog?.kind === 'protect' && (
        <ProtectDialog
          current={savePassword}
          onCancel={() => setDialog(null)}
          onConfirm={(pw) => {
            setSavePassword(pw)
            setDialog(null)
            setStatus(
              pw ? 'Senha definida. Ela vale para o próximo arquivo salvo.' : 'Senha removida. O próximo arquivo salvo abre sem senha.',
            )
          }}
        />
      )}
      {askPw && (
        <AskPasswordDialog
          key={String(askPw.wrong) + askPw.fileName}
          fileName={askPw.fileName}
          wrong={askPw.wrong}
          onConfirm={askPw.resolve}
          onCancel={() => askPw.resolve(null)}
        />
      )}
      {dialog?.kind === 'signature' && (
        <SignatureDialog
          onCancel={() => setDialog(null)}
          onConfirm={(sig) => {
            setDialog(null)
            setPendingImage(sig)
            setTool('image')
            setStatus('Clique na página onde a assinatura deve ficar, ou arraste para escolher o tamanho.')
          }}
        />
      )}

      {dialog?.kind === 'new-text' && (
        <TextDialog
          title={dialog.type === 'note' ? 'Nova nota' : 'Nova caixa de texto'}
          initial=""
          onCancel={() => setDialog(null)}
          onConfirm={(text) => {
            const base = { id: newId('ann'), pageId: dialog.pageId, text }
            if (dialog.type === 'note') addAnn({ ...base, type: 'note', color: '#ffd54f', at: dialog.at })
            else
              addAnn({
                ...base,
                type: 'text',
                color: style.color,
                at: dialog.at,
                size: style.textSize,
                rot: dialog.rot,
              })
            setDialog(null)
          }}
        />
      )}

      {dialog?.kind === 'edit-text' && (
        <TextDialog
          title={dialog.ann.type === 'note' ? 'Editar nota' : 'Editar texto'}
          initial={dialog.ann.text}
          onCancel={() => setDialog(null)}
          onDelete={() => {
            deleteAnn(dialog.ann.id)
            setDialog(null)
          }}
          onConfirm={(text) => {
            updateAnn({ ...dialog.ann, text })
            setDialog(null)
          }}
        />
      )}
    </div>
  )
}
