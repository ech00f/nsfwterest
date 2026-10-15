import { useEffect, useState, type FormEvent } from 'react'
import { api } from '../api'

interface BoardSummary {
  id: string
  title: string
  isPrivate: boolean
  pins: number
  cover: string | null
}

export function BoardPicker({ pinId, onClose }: { pinId: string; onClose: () => void }) {
  const [boards, setBoards] = useState<BoardSummary[]>([])
  const [added, setAdded] = useState<Record<string, boolean>>({})
  const [draft, setDraft] = useState('')
  const [isPrivate, setIsPrivate] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api<{ boards: BoardSummary[] }>('/boards/my')
      .then((r) => setBoards(r.boards))
      .catch(() => setError('подборки не загрузились'))
  }, [])

  async function addTo(boardId: string) {
    await api(`/boards/${boardId}/pins`, { method: 'POST', body: { pinId } })
    setAdded((prev) => ({ ...prev, [boardId]: true }))
  }

  async function createBoard(e: FormEvent) {
    e.preventDefault()
    const title = draft.trim()
    if (!title) return
    setBusy(true)
    setError(null)
    try {
      const r = await api<{ board: BoardSummary }>('/boards', {
        method: 'POST',
        body: { title, isPrivate: isPrivate },
      })
      setBoards([r.board, ...boards])
      setDraft('')
      await addTo(r.board.id)
    } catch {
      setError('подборка с таким названием уже есть')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="modal"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="modal__panel">
        <div className="modal__head">
          <span className="mono">сохранить в подборку</span>
          <button className="btn btn--ghost" onClick={onClose}>
            закрыть
          </button>
        </div>

        <div className="boardpicker__list">
          {boards.map((b) => (
            <button
              key={b.id}
              className="boardpicker__row"
              onClick={() => addTo(b.id)}
              disabled={added[b.id]}
            >
              {b.cover ? (
                <img className="boardpicker__cover" src={b.cover} alt="" />
              ) : (
                <span className="boardpicker__cover boardpicker__cover--empty mono">—</span>
              )}
              <span className="boardpicker__title">{b.title}</span>
              <span className="mono boardpicker__meta">
                {b.isPrivate ? 'приватный · ' : ''}
                {b.pins}
              </span>
              <span className="mono boardpicker__state">
                {added[b.id] ? 'добавлено' : 'добавить'}
              </span>
            </button>
          ))}
          {boards.length === 0 && <p className="mono">подборок пока нет — создайте ниже</p>}
        </div>

        <form className="boardpicker__create" onSubmit={createBoard}>
          <input
            className="input"
            placeholder="название новой подборки"
            maxLength={60}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <label className="mono topbar__safe">
            <input
              type="checkbox"
              checked={isPrivate}
              onChange={(e) => setIsPrivate(e.target.checked)}
            />{' '}
            приватный
          </label>
          <button className="btn btn--primary" disabled={busy || !draft.trim()}>
            создать и добавить
          </button>
        </form>

        {error && <p className="mono form__error">{error}</p>}
      </div>
    </div>
  )
}
