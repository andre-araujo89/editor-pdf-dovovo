import type { Bookmark } from '../lib/outline'

interface Props {
  bookmarks: Bookmark[]
  /** Posição de cada página no documento (PageItem.id -> índice). */
  pageIndex: Map<string, number>
  onGo: (index: number) => void
  onAdd: () => void
  onRename: (b: Bookmark) => void
  onDelete: (id: string) => void
  onIndent: (id: string, delta: number) => void
}

/** Lista de marcadores: clicar vai para a página. */
export function BookmarksPanel({ bookmarks, pageIndex, onGo, onAdd, onRename, onDelete, onIndent }: Props) {
  const visible = bookmarks.filter((b) => pageIndex.has(b.pageId))
  return (
    <div className="bookmarks">
      <button className="primary" onClick={onAdd} title="Marcador para a página atual">
        Adicionar marcador
      </button>
      {visible.length === 0 && <p className="muted">Nenhum marcador. Eles aparecem no índice lateral de outros leitores de PDF.</p>}
      <ul>
        {visible.map((b) => (
          <li key={b.id} style={{ paddingLeft: b.level * 12 }}>
            <button
              className="bm-title"
              onClick={() => onGo(pageIndex.get(b.pageId)!)}
              onDoubleClick={() => onRename(b)}
              title="Clique para ir; dois cliques para renomear"
            >
              {b.title}
              <span className="muted"> · p. {pageIndex.get(b.pageId)! + 1}</span>
            </button>
            <span className="bm-actions">
              <button onClick={() => onIndent(b.id, -1)} disabled={b.level === 0} title="Subir um nível" aria-label="Subir um nível">
                ‹
              </button>
              <button onClick={() => onIndent(b.id, 1)} title="Descer um nível (dentro do anterior)" aria-label="Descer um nível">
                ›
              </button>
              <button onClick={() => onDelete(b.id)} title="Excluir marcador" aria-label="Excluir marcador">
                ×
              </button>
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
