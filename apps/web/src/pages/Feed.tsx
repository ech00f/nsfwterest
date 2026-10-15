import { useEffect, useState } from 'react'
import { api } from '../api'
import type { FeedResponse } from '@nsfwterest/shared'
import { TopBar } from '../components/TopBar'
import type { PublicUser } from '@nsfwterest/shared'

export function Feed({ user, onLogout }: { user: PublicUser; onLogout: () => void }) {
  const [data, setData] = useState<FeedResponse | null>(null)

  useEffect(() => {
    api<FeedResponse>('/feed')
      .then(setData)
      .catch(() => setData({ pins: [], nextCursor: null }))
  }, [])

  return (
    <div className="app">
      <TopBar user={user} onLogout={onLogout} />
      <main className="grid-area">
        {data && data.pins.length > 0 ? (
          <div className="masonry">
            {data.pins.map((p) => (
              <div className="masonry__cell" key={p.id}>
                <img src={p.thumbPath} alt={p.title ?? ''} width={p.width} height={p.height} />
              </div>
            ))}
          </div>
        ) : (
          <EmptyGrid />
        )}
      </main>
    </div>
  )
}

function EmptyGrid() {
  return (
    <div className="empty">
      <div className="empty__head">
        <p className="mono">лента пуста // этап 1 — каркас</p>
        <h2 className="empty__title">
          ЗДЕСЬ БУДУТ
          <br />
          ПИНЫ
        </h2>
        <p className="mono empty__note">
          каркас живой: аккаунты, вход, стена. загрузка медиа — следующий этап.
        </p>
      </div>
      <div className="empty__cells">
        {Array.from({ length: 9 }, (_, i) => (
          <div className="empty__cell" key={i}>
            <span className="mono">{String(i + 1).padStart(2, '0')}</span>
            <span className="mono empty__cell-note">—</span>
          </div>
        ))}
      </div>
    </div>
  )
}
