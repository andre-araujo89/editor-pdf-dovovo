/**
 * Diferenças entre rodar no navegador e como aplicativo de desktop (Tauri).
 * No desktop, salvar abre a janela "Salvar como" do sistema; no navegador, baixa o arquivo.
 */
import { downloadBytes } from './files'

export const isDesktop = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

/** Muda o título da janela (e o nome mostrado na barra de tarefas). */
export function setWindowTitle(text: string): void {
  document.title = text
  if (!isDesktop) return
  void import('@tauri-apps/api/window').then(({ getCurrentWindow }) => getCurrentWindow().setTitle(text)).catch(() => {})
}

export interface FileKind {
  /** Nome do tipo na janela "Salvar como". */
  label: string
  ext: string
  mime: string
}

export const PDF_KIND: FileKind = { label: 'Documento PDF', ext: 'pdf', mime: 'application/pdf' }

function withExt(path: string, ext: string): string {
  return path.toLowerCase().endsWith(`.${ext}`) ? path : `${path}.${ext}`
}

/** Salva um arquivo (PDF por padrão). Devolve o caminho escolhido (desktop), 'baixado' (navegador) ou null se cancelado. */
export async function saveFile(bytes: Uint8Array, name: string, defaultDir?: string, kind: FileKind = PDF_KIND): Promise<string | null> {
  if (!isDesktop) {
    downloadBytes(bytes, name, kind.mime)
    return 'baixado'
  }
  const { save } = await import('@tauri-apps/plugin-dialog')
  const { writeFile } = await import('@tauri-apps/plugin-fs')
  const path = await save({
    defaultPath: defaultDir ? await joinPath(defaultDir, name) : name,
    filters: [{ name: kind.label, extensions: [kind.ext] }],
  })
  if (!path) return null
  await writeFile(withExt(path, kind.ext), bytes)
  return withExt(path, kind.ext)
}

/** Salva vários arquivos numa pasta escolhida (desktop) ou baixa todos (navegador). */
export async function saveMany(files: { name: string; bytes: Uint8Array }[]): Promise<string | null> {
  if (!isDesktop) {
    for (const f of files)
      downloadBytes(f.bytes, f.name, /\.png$/i.test(f.name) ? 'image/png' : /\.jpe?g$/i.test(f.name) ? 'image/jpeg' : 'application/pdf')
    return 'baixado'
  }
  const { open } = await import('@tauri-apps/plugin-dialog')
  const { writeFile } = await import('@tauri-apps/plugin-fs')
  const dir = await open({ directory: true, title: 'Escolha a pasta onde salvar os arquivos' })
  if (!dir || Array.isArray(dir)) return null
  for (const f of files) await writeFile(await joinPath(dir, f.name), f.bytes)
  return dir
}

async function joinPath(dir: string, name: string): Promise<string> {
  const { join } = await import('@tauri-apps/api/path')
  return join(dir, name)
}

function baseNameOf(path: string): string {
  return path.split(/[\\/]/).pop() || 'documento.pdf'
}

/** Pasta de um caminho de arquivo. */
export function dirOf(path: string): string | undefined {
  const i = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  return i > 0 ? path.slice(0, i) : undefined
}

/** Lê arquivos do disco (desktop) e os devolve como File, com o caminho original anotado. */
export async function readPaths(paths: string[]): Promise<File[]> {
  const { readFile } = await import('@tauri-apps/plugin-fs')
  const files: File[] = []
  for (const p of paths) {
    const bytes = await readFile(p)
    const file = new File([bytes], baseNameOf(p), { type: 'application/pdf' })
    filePaths.set(file, p)
    files.push(file)
  }
  return files
}

/** Caminho no disco de um File aberto pelo desktop, se houver. */
export const filePaths = new WeakMap<File, string>()

/**
 * Chama `onOpen` com os PDFs usados para abrir o app (dois cliques num arquivo,
 * "Abrir com", ou arquivos enviados depois pelo sistema no macOS).
 */
export async function listenForOpenedFiles(onOpen: (files: File[]) => void): Promise<() => void> {
  if (!isDesktop) return () => {}
  const { invoke } = await import('@tauri-apps/api/core')
  const { listen } = await import('@tauri-apps/api/event')
  const initial = await invoke<string[]>('arquivos_iniciais')
  if (initial.length) onOpen(await readPaths(initial))
  const unlisten = await listen<string[]>('abrir-arquivos', async (e) => {
    await invoke<string[]>('arquivos_iniciais') // já entregues pelo evento
    if (e.payload.length) onOpen(await readPaths(e.payload))
  })
  return unlisten
}
