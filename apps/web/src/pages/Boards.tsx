import { useEffect, useState, type FormEvent } from 'react'
import { api } from '../api'
import type { FeedResponse, Pin } from '@nsfwterest/shared'
import { navigate } from '../router'
import { PinCard } from '../components/PinCard'
import { Masonry, pinCardHeight } from '../components/Masonry'

interface BoardSummary {
  id: string
  title: string
  isPrivate: boolean
  pins: number
  cover: string | null
}

export function Boards() {
  const [boards, setBoards] = useState<BoardSummary[]>([])
  const [saved, setSaved] = useState<Pin[]>([])
  const [draft, setDraft] = useState('')
  const [isPrivate, setIsPrivate] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api<{ boards: BoardSummary[] }>('/boards/my')
      .then((r) => setBoards(r.boards))
      .catch(() => setError('подборки не загрузились'))
    api<FeedResponse>('/users/me/saves')
      .then((r) => setSaved(r.pins))
      .catch(() => {})
  }, [])

  async function createBoard(e: FormEvent) {
    e.preventDefault()
    const title = draft.trim()
    if (!title) return
    try {
      const r = await api<{ board: BoardSummary }>('/boards', {
        method: 'POST',
        body: { title, isPrivate },
      })
      setBoards([r.board, ...boards])
      setDraft('')
    } catch {
      setError('подборка с таким названием уже есть')
    }
  }

  return (
    <div className="page">
      <header className="boards-head">
        <h2 className="empty__title">МОИ ПОДБОРКИ</h2>
        <form className="boards-head__create" onSubmit={createBoard}>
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
          <button className="btn btn--primary" disabled={!draft.trim()}>
            создать
          </button>
        </form>
        {error && <p className="mono form__error">{error}</p>}
      </header>

      {boards.length > 0 ? (
        <div className="boards-grid">
          {boards.map((b) => (
            <button className="boardcard" key={b.id} onClick={() => navigate(`/board/${b.id}`)}>
              {b.cover ? (
                <img className="boardcard__cover" src={b.cover} alt="" />
              ) : (
                <span className="boardcard__cover boardcard__cover--empty mono">—</span>
              )}
              <span className="boardcard__title">{b.title}</span>
              <span className="mono boardcard__meta">
                {b.isPrivate ? 'приватный · ' : ''}
                {b.pins} пинов
              </span>
            </button>
          ))}
        </div>
      ) : (
        <p className="mono profile__empty">подборок пока нет. создайте первую сверху.</p>
      )}

      <section className="boards-saved">
        <p className="mono profile__section-title">сохранённые</p>
        {saved.length > 0 ? (
          <Masonry items={saved} itemHeight={(p) => pinCardHeight(p as Pin)}>
            {(p, i) => <PinCard key={(p as Pin).id} pin={p as Pin} safeMode={false} index={i} />}
          </Masonry>
        ) : (
          <p className="mono profile__empty">ничего не сохранено — жми «сохранить» на пине</p>
        )}
      </section>
    </div>
  )
}

interface BoardDetailData {
  board: {
    id: string
    title: string
    isPrivate: boolean
    isOwner: boolean
    owner: { id: string; username: string }
  }
  pins: Pin[]
}

export function BoardDetail({ id }: { id: string }) {
  const [data, setData] = useState<BoardDetailData | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setData(null)
    api<BoardDetailData>(`/boards/${id}`)
      .then(setData)
      .catch(() => setError('подборка не найдена или приватная'))
  }, [id])

  async function removePin(pinId: string) {
    if (!data) return
    await api(`/boards/${id}/pins/${pinId}`, { method: 'DELETE' })
    setData({ ...data, pins: data.pins.filter((p) => p.id !== pinId) })
  }

  if (error && !data) return <div className="page"><p className="mono">{error}</p></div>
  if (!data) return <div className="page"><p className="mono">загрузка…</p></div>

  return (
    <div className="page">
      <header className="profile">
        <div className="profile__info">
          <h2 className="profile__name">{data.board.title}</h2>
          <p className="mono profile__stats">
            {data.board.isPrivate ? 'приватный · ' : 'публичный · '}
            <button className="mono closeup__author-link" onClick={() => navigate(`/user/${data.board.owner.username}`)}>
              @{data.board.owner.username}
            </button>
            {' · '}
            {data.pins.length} пинов
          </p>
        </div>
      </header>

      {data.pins.length > 0 ? (
        <Masonry items={data.pins} itemHeight={(p) => pinCardHeight(p as Pin)}>
          {(p, i) => (
            <div key={(p as Pin).id} className="board-pin">
              <PinCard pin={p as Pin} safeMode={false} index={i} />
              {data.board.isOwner && (
                <button className="btn btn--ghost board-pin__remove" onClick={() => removePin((p as Pin).id)}>
                  убрать из подборки
                </button>
              )}
            </div>
          )}
        </Masonry>
      ) : (
        <p className="mono profile__empty">в подборке пока пусто</p>
      )}
    </div>
  )
}
