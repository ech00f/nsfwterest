import { useEffect, useState } from 'react'
import { api } from '../api'
import { Avatar } from '../components/Avatar'

interface Notif {
  id: string
  kind: string
  text: string
  createdAt: string
  actor: string
  pin: { id: string; thumbPath: string; title: string | null } | null
}

function relTime(iso: string): string {
  const diff = (Date.now() - new Date(iso).getTime()) / 1000
  if (diff < 60) return 'только что'
  if (diff < 3600) return `${Math.floor(diff / 60)} мин назад`
  if (diff < 86400) return `${Math.floor(diff / 3600)} ч назад`
  return `${Math.floor(diff / 86400)} дн назад`
}

export function Notifications({ onAllRead }: { onAllRead: () => void }) {
  const [items, setItems] = useState<Notif[]>([])
  const [unread, setUnread] = useState(0)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    api<{ items: Notif[]; unread: number }>('/notifications')
      .then((r) => {
        setItems(r.items)
        setUnread(r.unread)
      })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  async function markAll() {
    try {
      await api('/notifications/read', { method: 'POST' })
      setUnread(0)
      onAllRead()
    } catch {}
  }

  return (
    <div className="page">
      <header className="searchhead">
        <p className="mono">
          уведомления{unread > 0 ? ` — непрочитанных: ${unread}` : ''}
        </p>
        {items.length > 0 && unread > 0 && (
          <button className="btn btn--ghost" onClick={markAll}>
            отметить прочитанными
          </button>
        )}
      </header>

      {loading && <p className="mono profile__empty">загружаем…</p>}
      {!loading && items.length === 0 && (
        <p className="mono profile__empty">пока тихо. лайки, комменты, репины и подписки будут появляться здесь.</p>
      )}

      <div className="notiflist">
        {items.map((n) => (
          <div className="notif" key={n.id}>
            <Avatar username={n.actor} size={28} />
            <div className="notif__body">
              <p className="mono notif__text">
                <a className="notif__actor" href={`#/user/${n.actor}`}>
                  @{n.actor}
                </a>{' '}
                {n.text} · {relTime(n.createdAt)}
              </p>
            </div>
            {n.pin && (
              <a className="notif__thumb" href={`#/pin/${n.pin.id}`}>
                <img src={n.pin.thumbPath} alt={n.pin.title ?? ''} loading="lazy" decoding="async" />
              </a>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
