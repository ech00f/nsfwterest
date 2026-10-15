import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../api'
import type { FeedResponse, Pin, PublicUser } from '@nsfwterest/shared'
import { TopBar } from '../components/TopBar'
import { UploadModal } from '../components/UploadModal'

type Tab = 'fresh' | 'popular' | 'following'

const tabs: { key: Tab; label: string }[] = [
  { key: 'fresh', label: 'свежее' },
  { key: 'popular', label: 'популярное' },
  { key: 'following', label: 'подписки' },
]

export function Feed({ user, onLogout }: { user: PublicUser; onLogout: () => void }) {
  const [tab, setTab] = useState<Tab>('fresh')
  const [pins, setPins] = useState<Pin[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [done, setDone] = useState(false)
  const [safeMode, setSafeMode] = useState(() => localStorage.getItem('nsfw_safe') !== '0')
  const [uploadOpen, setUploadOpen] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const sentinel = useRef<HTMLDivElement>(null)

  useEffect(() => {
    localStorage.setItem('nsfw_safe', safeMode ? '1' : '0')
  }, [safeMode])

  const load = useCallback(
    async (nextTab: Tab, cur: string | null) => {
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
    },
    [],
  )

  // сброс и первичная загрузка при смене вкладки или после аплоада
  useEffect(() => {
    setPins([])
    setCursor(null)
    setDone(false)
    load(tab, null)
  }, [tab, reloadKey, load])

  // бесконечный скролл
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
    <div className="app">
      <TopBar
        user={user}
        safeMode={safeMode}
        onSafeMode={setSafeMode}
        onUpload={() => setUploadOpen(true)}
        onLogout={onLogout}
      />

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
              <PinCard key={p.id} pin={p} safeMode={safeMode} index={i} />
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

      {uploadOpen && (
        <UploadModal
          onClose={() => setUploadOpen(false)}
          onUploaded={() => {
            setUploadOpen(false)
            setReloadKey((k) => k + 1)
          }}
        />
      )}
    </div>
  )
}

function PinCard({ pin, safeMode, index }: { pin: Pin; safeMode: boolean; index: number }) {
  const [revealed, setRevealed] = useState(false)
  const hidden = pin.isSensitive && safeMode && !revealed
  const ratio = pin.width && pin.height ? pin.width / pin.height : 3 / 4

  return (
    <figure className="pin">
      <div className="pin__frame" style={{ aspectRatio: `${ratio}` }}>
        <img
          className={hidden ? 'pin__img pin__img--blurred' : 'pin__img'}
          src={pin.thumbPath}
          alt={pin.title ?? ''}
          loading={index < 12 ? 'eager' : 'lazy'}
        />
        {hidden && (
          <button className="pin__veil" onClick={() => setRevealed(true)}>
            <span className="mono">sensitive · нажми, чтобы показать</span>
          </button>
        )}
      </div>
      <figcaption className="pin__meta">
        {pin.title && <span className="pin__title">{pin.title}</span>}
        <span className="mono pin__sub">
          @{pin.author.username}
          {typeof pin.likes === 'number' ? ` · ${pin.likes} ♥` : ''}
        </span>
        {pin.tags && pin.tags.length > 0 && (
          <span className="pin__tags">
            {pin.tags.slice(0, 4).map((t) => (
              <span className="mono pin__tag" key={t.slug}>
                #{t.slug}
              </span>
            ))}
          </span>
        )}
      </figcaption>
    </figure>
  )
}

function EmptyGrid({ tab }: { tab: Tab }) {
  const note =
    tab === 'following'
      ? 'подписок пока нет — лента подписок соберётся сама, когда появятся авторы.'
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
