import { useState } from 'react'
import type { Pin } from '@nsfwterest/shared'
import { api, ApiError } from '../api'

export function PinCard({ pin, safeMode, index }: { pin: Pin; safeMode: boolean; index: number }) {
  const [revealed, setRevealed] = useState(false)
  const [reportStage, setReportStage] = useState<'idle' | 'confirm' | 'done'>('idle')

  async function reportPin(e: React.MouseEvent) {
    e.preventDefault()
    e.stopPropagation()
    if (reportStage === 'done') return
    if (reportStage === 'idle') {
      setReportStage('confirm')
      setTimeout(() => setReportStage((st) => (st === 'confirm' ? 'idle' : st)), 2500)
      return
    }
    try {
      await api(`/pins/${pin.id}/report`, { method: 'POST', body: { reason: '' } })
      setReportStage('done')
    } catch (err) {
      setReportStage(err instanceof ApiError && err.code === 'already_reported' ? 'done' : 'idle')
    }
  }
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
            loading={index < 12 ? "eager" : "lazy"}
            decoding="async"
          />
          {hidden && (
            <span className="pin__veil">
              <span className="mono">sensitive</span>
            </span>
          )}
        </div>
      </a>
      <button
        className={reportStage === 'confirm' ? 'pin__report pin__report--confirm' : 'pin__report'}
        title="пожаловаться"
        onClick={reportPin}
      >
        {reportStage === 'confirm' ? 'точно?' : reportStage === 'done' ? '✓' : '!'}
      </button>
      <figcaption className="pin__meta">
        {pin.title && <span className="pin__title">{pin.title}</span>}
        <span className="mono pin__sub">
          {typeof pin.likes === 'number' && pin.likes > 0 ? `${pin.likes} ♥ · ` : ''}
          {pin.repinOf ? `репин от @${pin.repinOf.author.username} · ` : ''}@
          {pin.author.username}
        </span>
        {pin.tags && pin.tags.length > 0 && (
          <span className="pin__tags">
            {pin.tags.slice(0, 4).map((t) => (
              <a className="mono pin__tag" key={t.slug} href={`#/search/?tag=${t.slug}`}>
                #{t.slug}
              </a>
            ))}
          </span>
        )}
      </figcaption>
    </figure>
  )
}
