import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../api'
import type { FeedResponse, Pin } from '@nsfwterest/shared'
import { PinCard } from '../components/PinCard'
import { Masonry, pinCardHeight } from '../components/Masonry'

type Sort = 'fresh' | 'popular'

const sorts: { key: Sort; label: string }[] = [
  { key: 'fresh', label: 'свежие' },
  { key: 'popular', label: 'популярные' },
]

export function Search({
  q,
  tag,
  safeMode,
}: {
  q: string
  tag: string
  safeMode: boolean
}) {
  const [sort, setSort] = useState<Sort>('fresh')
  const [pins, setPins] = useState<Pin[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [done, setDone] = useState(false)
  const sentinel = useRef<HTMLDivElement>(null)

  const load = useCallback(
    async (nextSort: Sort, cur: string | null) => {
      setLoading(true)
      try {
        const qs = new URLSearchParams()
        if (q) qs.set('q', q)
        if (tag) qs.set('tag', tag)
        qs.set('sort', nextSort)
        if (cur) qs.set('cursor', cur)
        const r = await api<FeedResponse>(`/search?${qs}`)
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
    [q, tag],
  )

  useEffect(() => {
    setPins([])
    setCursor(null)
    setDone(false)
    if (q || tag) load(sort, null)
    else setLoading(false)
  }, [q, tag, sort, load])

  useEffect(() => {
    const el = sentinel.current
    if (!el) return
    const io = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting && !loading && !done && cursor) load(sort, cursor)
    })
    io.observe(el)
    return () => io.disconnect()
  }, [loading, done, cursor, sort, load])

  const nothing = !q && !tag

  return (
    <div className="page">
      <header className="searchhead">
        <p className="mono">
          {nothing
            ? 'введи запрос в поиске сверху или нажми тег на любом пине'
            : tag
              ? `по тегу #${tag}`
              : `по запросу «${q}»`}
        </p>
        <div className="feedtabs searchhead__tabs">
          {sorts.map((s) => (
            <button
              key={s.key}
              className={sort === s.key ? 'tab tab--on' : 'tab'}
              onClick={() => setSort(s.key)}
            >
              {s.label}
            </button>
          ))}
          {(q || tag) && (
            <a className="mono searchhead__reset" href="#/">
              сбросить
            </a>
          )}
        </div>
      </header>

      <main className="grid-area">
        {nothing ? (
          <EmptySearch />
        ) : pins.length > 0 ? (
          <Masonry items={pins} itemHeight={(p) => pinCardHeight(p as Pin)}>
            {(p, i) => <PinCard key={(p as Pin).id} pin={p as Pin} safeMode={safeMode} index={i} />}
          </Masonry>
        ) : loading ? (
          <p className="mono profile__empty">ищем…</p>
        ) : (
          <p className="mono profile__empty">ничего не нашлось. попробуй другое слово или тег.</p>
        )}
        <div ref={sentinel} style={{ height: 1 }} />
        {loading && pins.length > 0 && <p className="mono feed__status">догружаем…</p>}
        {!loading && done && pins.length > 0 && <p className="mono feed__status">это всё</p>}
      </main>
    </div>
  )
}

function EmptySearch() {
  const [tags, setTags] = useState<{ slug: string; label: string; count: number }[]>([])
  useEffect(() => {
    api<{ tags: { slug: string; label: string; count: number }[] }>('/tags/popular')
      .then((r) => setTags(r.tags))
      .catch(() => {})
  }, [])
  return (
    <div className="empty">
      <h2 className="empty__title">
        ПОИСК
        <br />В НАЛИЧИИ
      </h2>
      <p className="mono empty__note">
        ищет по названиям, описаниям и тегам, понимает формы слов: «красного» найдёт «красный».
        теги на пинах кликабельны — это фильтры.
      </p>
      {tags.length > 0 && (
        <div className="tagchips">
          {tags.map((t) => (
            <a className="mono tagchip" key={t.slug} href={`#/search/?tag=${t.slug}`}>
              #{t.slug} · {t.count}
            </a>
          ))}
        </div>
      )}
    </div>
  )
}
