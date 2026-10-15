import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../api'
import type { FeedResponse, Pin } from '@nsfwterest/shared'

type Tab = 'fresh' | 'popular' | 'following'

const tabs: { key: Tab; label: string }[] = [
  { key: 'fresh', label: 'свежее' },
  { key: 'popular', label: 'популярное' },
  { key: 'following', label: 'подписки' },
]

export function Feed({
  safeMode,
  reloadKey,
}: {
  user: unknown
  safeMode: boolean
  reloadKey: number
}) {
  const [tab, setTab] = useState<Tab>('fresh')
  const [pins, setPins] = useState<Pin[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [done, setDone] = useState(false)
  const sentinel = useRef<HTMLDivElement>(null)

  const load = useCallback(async (nextTab: Tab, cur: string | null) => {
    setLoading(true)
    try {
      const qs = new URLSearchParams({ tab: nextTab })
      if (cur) qs.set('cursor', cur)
      const r = await api<FeedResponse>(`/feed?${qs}`)
      setPins((prev) => (cur ? [...prev, ...r.pins] : r.pins))
      setCursor(r.nextCursor)
      if (!r.nextCursor) setDone(true)
    } catch {
      if (!cur) setPins([])
      setDone(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    setPins([])
    setCursor(null)
    setDone(false)
    load(tab, null)
  }, [tab, reloadKey, load])

  useEffect(() => {
    const el = sentinel.current
    if (!el) return
    const io = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting && !loading && !done && cursor) load(tab, cursor)
    })
    io.observe(el)
    return () => io.disconnect()
  }, [loading, done, cursor, tab, load])

  return (
    <>
      <nav className="feedtabs">
        {tabs.map((t) => (
          <button
            key={t.key}
            className={tab === t.key ? 'tab tab--on' : 'tab'}
            onClick={() => setTab(t.key)}
          >
            {t.label}
          </button>
        ))}
      </nav>

      <main className="grid-area">
        {pins.length > 0 ? (
          <div className="masonry">
            {pins.map((p, i) => (
              <FeedCard key={p.id} pin={p} safeMode={safeMode} index={i} />
            ))}
          </div>
        ) : loading ? (
          <div className="empty">
            <p className="mono">загрузка…</p>
          </div>
        ) : (
          <EmptyGrid tab={tab} />
        )}
        <div ref={sentinel} style={{ height: 1 }} />
        {loading && pins.length > 0 && <p className="mono feed__status">догружаем…</p>}
        {!loading && done && pins.length > 0 && <p className="mono feed__status">это всё</p>}
      </main>
    </>
  )
}

function FeedCard({ pin, safeMode, index }: { pin: Pin; safeMode: boolean; index: number }) {
  const [revealed, setRevealed] = useState(false)
  const hidden = pin.isSensitive && safeMode && !revealed
  const ratio = pin.width && pin.height ? pin.width / pin.height : 3 / 4

  return (
    <figure className="pin">
      <a href={`#/pin/${pin.id}`} className="pin__media-link">
        <div className="pin__frame" style={{ aspectRatio: `${ratio}` }}>
          <img
            className={hidden ? 'pin__img pin__img--blurred' : 'pin__img'}
            src={pin.thumbPath}
            alt={pin.title ?? ''}
            loading={index < 12 ? 'eager' : 'lazy'}
          />
          {hidden && (
            <span className="pin__veil">
              <span className="mono">sensitive</span>
            </span>
          )}
        </div>
      </a>
      <figcaption className="pin__meta">
        {pin.title && <span className="pin__title">{pin.title}</span>}
        <span className="mono pin__sub">
          {typeof pin.likes === 'number' && pin.likes > 0 ? `${pin.likes} ♥ · ` : ''}
          {pin.repinOf ? `репин от @${pin.repinOf.author.username} · ` : ''}@
          {pin.author.username}
        </span>
      </figcaption>
    </figure>
  )
}

function EmptyGrid({ tab }: { tab: Tab }) {
  const note =
    tab === 'following'
      ? 'подписок пока нет — подпишитесь на авторов из деталек пинов.'
      : 'пинов пока нет. нажми «+ загрузить» — первый пин окупит всё.'

  return (
    <div className="empty">
      <div className="empty__head">
        <p className="mono">
          {tab === 'fresh' ? 'лента пуста' : tab === 'popular' ? 'нет голосов' : 'подписок нет'}
        </p>
        <h2 className="empty__title">
          {tab === 'following' ? (
            <>
              ТИХО
              <br />В ПОДПИСКАХ
            </>
          ) : (
            <>
              ЗДЕСЬ БУДУТ
              <br />
              ПИНЫ
            </>
          )}
        </h2>
        <p className="mono empty__note">{note}</p>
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
