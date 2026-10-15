import { useEffect, useState } from 'react'
import { api } from '../api'
import type { FeedResponse, Pin } from '@nsfwterest/shared'
import { navigate } from '../router'

interface ProfileData {
  user: { id: string; username: string; createdAt: string; bio: string | null }
  isMe: boolean
  followers: number
  following: number
  pins: number
  isFollowing: boolean
}

interface BoardSummary {
  id: string
  title: string
  isPrivate: boolean
  pins: number
  cover: string | null
}

export function Profile({ username }: { username: string }) {
  const [data, setData] = useState<ProfileData | null>(null)
  const [pins, setPins] = useState<Pin[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [boards, setBoards] = useState<BoardSummary[]>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setData(null)
    setPins([])
    setCursor(null)
    setError(null)
    api<ProfileData>(`/users/${username}`)
      .then(setData)
      .catch(() => setError('пользователь не найден'))
    api<{ boards: BoardSummary[] }>(`/users/${username}/boards`)
      .then((r) => setBoards(r.boards))
      .catch(() => {})
    loadPins(username, null, true)
  }, [username])

  async function loadPins(u: string, cur: string | null, replace = false) {
    try {
      const qs = cur ? `?cursor=${encodeURIComponent(cur)}` : ''
      const r = await api<FeedResponse>(`/users/${u}/pins${qs}`)
      setPins((prev) => (replace || !cur ? r.pins : [...prev, ...r.pins]))
      setCursor(r.nextCursor)
    } catch {
      if (!cur) setPins([])
    }
  }

  async function toggleFollow() {
    if (!data || data.isMe) return
    const r = await api<{ isFollowing: boolean }>(`/users/${username}/follow`, {
      method: data.isFollowing ? 'DELETE' : 'POST',
    })
    setData({ ...data, isFollowing: r.isFollowing, followers: data.followers + (r.isFollowing ? 1 : -1) })
  }

  if (error && !data) return <div className="page"><p className="mono">{error}</p></div>
  if (!data) return <div className="page"><p className="mono">загрузка…</p></div>

  return (
    <div className="page">
      <header className="profile">
        <div className="profile__avatar mono">{data.user.username.slice(0, 2)}</div>
        <div className="profile__info">
          <h2 className="profile__name">{data.user.username}</h2>
          <p className="mono profile__stats">
            пины {data.pins} · подписчики {data.followers} · подписки {data.following}
          </p>
          {data.user.bio && <p className="profile__bio">{data.user.bio}</p>}
        </div>
        {!data.isMe && (
          <button
            className={data.isFollowing ? 'btn btn--ghost' : 'btn btn--primary'}
            onClick={toggleFollow}
          >
            {data.isFollowing ? 'отписаться' : 'подписаться'}
          </button>
        )}
      </header>

      {boards.length > 0 && (
        <section className="profile__boards">
          <p className="mono profile__section-title">подборки</p>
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
        </section>
      )}

      <section>
        <p className="mono profile__section-title">пины</p>
        {pins.length > 0 ? (
          <div className="masonry">
            {pins.map((p, i) => (
              <PinCardLink key={p.id} pin={p} index={i} />
            ))}
          </div>
        ) : (
          <p className="mono profile__empty">пинов нет</p>
        )}
        {cursor && (
          <button className="btn" onClick={() => loadPins(username, cursor)}>
            ещё
          </button>
        )}
      </section>
    </div>
  )
}

export function PinCardLink({ pin, index }: { pin: Pin; index: number }) {
  const ratio = pin.width && pin.height ? pin.width / pin.height : 3 / 4
  return (
    <figure className="pin">
      <a href={`#/pin/${pin.id}`} className="pin__media-link">
        <div className="pin__frame" style={{ aspectRatio: `${ratio}` }}>
          <img src={pin.thumbPath} alt={pin.title ?? ''} loading={index < 12 ? 'eager' : 'lazy'} />
        </div>
      </a>
      <figcaption className="pin__meta">
        {pin.title && <span className="pin__title">{pin.title}</span>}
        <span className="mono pin__sub">
          {typeof pin.likes === 'number' ? `${pin.likes} ♥ · ` : ''}@{pin.author.username}
        </span>
      </figcaption>
    </figure>
  )
}
