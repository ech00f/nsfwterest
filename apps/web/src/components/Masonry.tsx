import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'


const CARD_META = 92

export function pinCardHeight(pin: { width?: number | null; height?: number | null }): number {
  const ratio = pin.width && pin.height ? pin.height / pin.width : 1.3
  return Math.round(300 * ratio) + CARD_META
}

// js-masonry: раскладываем детей по кратчайшим колонкам. css multi-columns
// внутри grid-контейнеров у chrome ломаются — вся партия уходит в первую
// колонку. так надёжно в любом родителе.

function columnsFor(width: number): number {
  if (width >= 1100) return 4
  if (width >= 820) return 3
  return 2
}

export function Masonry({
  items,
  itemHeight,
  children,
  dense = false,
}: {
  items: unknown[]
  // приблизительная высота элемента: фронт заранее не знает layout,
  // достаточно оценки — колонки всё равно пересчитываются на resize
  itemHeight: (item: unknown, i: number) => number
  children: (item: unknown, i: number) => ReactNode
  dense?: boolean
}) {
  const [cols, setCols] = useState(() =>
    typeof window === 'undefined' ? 4 : columnsFor(window.innerWidth),
  )

  useEffect(() => {
    const onResize = () => setCols(columnsFor(window.innerWidth))
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const buckets = useMemo(() => {
    const heights = new Array(cols).fill(0)
    const buckets: { item: unknown; i: number }[][] = Array.from({ length: cols }, () => [])
    items.forEach((item, i) => {
      let shortest = 0
      for (let c = 1; c < cols; c++) if (heights[c] < heights[shortest]) shortest = c
      heights[shortest] += itemHeight(item, i)
      buckets[shortest].push({ item, i })
    })
    return buckets
  }, [items, cols, itemHeight])

  return (
    <div className={dense ? 'masonry-grid masonry-grid--dense' : 'masonry-grid'}>
      {buckets.map((bucket, c) => (
        <div className="masonry-grid__col" key={c}>
          {bucket.map(({ item, i }) => children(item, i))}
        </div>
      ))}
    </div>
  )
}
