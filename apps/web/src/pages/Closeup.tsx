import { useEffect, useState, type FormEvent } from 'react'
import { api, ApiError } from '../api'
import type { Pin, PublicUser } from '@nsfwterest/shared'
import { navigate } from '../router'
import { BoardPicker } from '../components/BoardPicker'
import { Avatar } from '../components/Avatar'
import { PinCard } from '../components/PinCard'
import { Masonry, pinCardHeight } from '../components/Masonry'

interface Comment {
  id: string
  parentId?: string | null
  body: string
  createdAt: string
  username: string
}

interface PinDetail extends Pin {
  mediaPath: string
  description?: string | null
  likedByMe: boolean
  savedByMe: boolean
  tags: { slug: string; label: string }[]
}

export function Closeup({ id, user }: { id: string; user: PublicUser }) {
  const [pin, setPin] = useState<PinDetail | null>(null)
  const [comments, setComments] = useState<Comment[]>([])
  const [revealed, setRevealed] = useState(false)
  const [repinned, setRepinned] = useState(false)
  const [boardOpen, setBoardOpen] = useState(false)
  const [isFollowing, setIsFollowing] = useState(false)
  const [commentDraft, setCommentDraft] = useState('')
  const [replyTo, setReplyTo] = useState<Comment | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [reported, setReported] = useState(false)
  const [confirmStage, setConfirmStage] = useState<'idle' | 'confirm'>('idle')
  const [similar, setSimilar] = useState<Pin[]>([])

  useEffect(() => {
    setPin(null)
    setComments([])
    setRevealed(false)
    setRepinned(false)
    // один заход: пин+подписка параллельно, комменты независимо
    const pinReq = api<{ pin: PinDetail }>(`/pins/${id}`)
    Promise.all([
      pinReq,
      pinReq.then((r) => api<{ isFollowing: boolean }>(`/users/${r.pin.author.username}`)),
    ])
      .then(([pr, fr]) => {
        setPin(pr.pin)
        setIsFollowing(fr.isFollowing)
      })
      .catch(() => setError('пин не найден'))
    api<{ comments: Comment[] }>(`/pins/${id}/comments`)
      .then((r) => setComments(r.comments))
      .catch(() => {})
    api<{ pins: Pin[] }>(`/pins/${id}/similar`)
      .then((r) => setSimilar(r.pins))
      .catch(() => {})
  }, [id])

  async function toggleLike() {
    if (!pin) return
    try {
      const r = await api<{ likes: number; likedByMe: boolean }>(
        `/pins/${pin.id}/like`,
        { method: pin.likedByMe ? 'DELETE' : 'POST' },
      )
      setPin({ ...pin, likes: r.likes, likedByMe: r.likedByMe })
      setError(null)
    } catch {
      setError('лайк не прошёл — попробуй ещё раз')
    }
  }

  async function toggleSave() {
    if (!pin) return
    try {
      const r = await api<{ savedByMe: boolean }>(
        `/pins/${pin.id}/save`,
        { method: pin.savedByMe ? 'DELETE' : 'POST' },
      )
      setPin({ ...pin, savedByMe: r.savedByMe })
      setError(null)
    } catch {
      setError('сохранение не прошло — попробуй ещё раз')
    }
  }

  async function repin() {
    if (!pin || repinned) return
    try {
      await api(`/pins/${pin.id}/repin`, { method: 'POST' })
      setRepinned(true)
      setError(null)
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === 'already_repin') {
          setRepinned(true)
          setError('ты уже репинул этот пин')
        } else if (err.code === 'rate_limited') {
          setError('слишком много репинов — лимит 20 в час')
        } else if (err.code === 'own_pin') {
          setError('свой пин репинуть нельзя')
        } else {
          setError('не получилось репинуть')
        }
      } else {
        setError('не получилось репинуть')
      }
    }
  }

  async function report() {
    if (!pin || reported) return
    if (confirmStage !== 'confirm') {
      setConfirmStage('confirm')
      setTimeout(() => setConfirmStage((st) => (st === 'confirm' ? 'idle' : st)), 2500)
      return
    }
    try {
      await api(`/pins/${pin.id}/report`, { method: 'POST', body: { reason: '' } })
      setConfirmStage('idle')
      setReported(true)
      setError(null)
    } catch (err) {
      if (err instanceof ApiError && err.code === 'already_reported') {
        setReported(true)
      } else if (err instanceof ApiError && err.code === 'rate_limited') {
        setError('слишком много жалоб — подожди')
      } else {
        setError('жалоба не отправилась')
      }
    }
  }

  async function toggleFollow() {
    if (!pin || pin.author.username === user.username) return
    try {
      const r = await api<{ isFollowing: boolean }>(
        `/users/${pin.author.username}/follow`,
        { method: isFollowing ? 'DELETE' : 'POST' },
      )
      setIsFollowing(r.isFollowing)
      setError(null)
    } catch {
      setError('подписка не сработала — попробуй ещё раз')
    }
  }

  async function submitComment(e: FormEvent) {
    e.preventDefault()
    if (!pin || !commentDraft.trim()) return
    try {
      const r = await api<{ comment: Comment }>(`/pins/${pin.id}/comments`, {
        method: 'POST',
        body: { body: commentDraft },
      })
      setComments([...comments, r.comment])
      setCommentDraft('')
    } catch {
      setError('комментарий не прошёл')
    }
  }

  if (error && !pin) {
    return (
      <div className="page">
        <p className="mono">{error}</p>
      </div>
    )
  }

  if (!pin) {
    return (
      <div className="page">
        <p className="mono">загрузка…</p>
      </div>
    )
  }

  const hidden = pin.isSensitive && localStorage.getItem('nsfw_safe') !== '0' && !revealed
  const mine = pin.author.username === user.username

  return (
    <div className="page">
      <article className="closeup">
        <div className="closeup__media-wrap">
          <div className="closeup__media-frame">
            <img
              className={hidden ? 'pin__img pin__img--blurred' : 'pin__img'}
              src={pin.mediaPath}
              alt={pin.title ?? ''}
            />
            {hidden && (
              <button className="pin__veil" onClick={() => setRevealed(true)}>
                <span className="mono">sensitive · нажми, чтобы показать</span>
              </button>
            )}
          </div>
        </div>

        <div className="closeup__side">
          <div className="closeup__actions">
            <button
              className={pin.likedByMe ? 'btn btn--primary' : 'btn'}
              onClick={toggleLike}
            >
              {pin.likedByMe ? '♥ ' : '♡ '} {pin.likes}
            </button>
            <button
              className={pin.savedByMe ? 'btn btn--primary' : 'btn'}
              onClick={toggleSave}
            >
              {pin.savedByMe ? 'сохранено' : 'сохранить'}
            </button>
            <button className="btn" onClick={() => setBoardOpen(true)}>
              в подборку
            </button>
            <button className="btn" onClick={repin} disabled={repinned || mine}>
              {repinned ? 'репинут' : 'репин'}
            </button>
            <button
              className={
                mine
                  ? 'reportbtn reportbtn--own'
                  : reported
                    ? 'reportbtn reportbtn--done'
                    : confirmStage === 'confirm'
                      ? 'reportbtn reportbtn--confirm'
                      : 'reportbtn'
              }
              onClick={report}
              disabled={reported || mine}
              title={mine ? 'это ваш пин — пожаловаться нельзя' : 'нарушение правил — бот модератора увидит мгновенно'}
            >
                <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
                  <path
                    fill="currentColor"
                    d="M5 2v20H3V2h2zm2 .5c2.5 1.2 5 1.2 7.5 0 2-1 4-1 6.5.5v11c-2.5-1.5-4.5-1.5-6.5-.5-2.5 1.2-5 1.2-7.5 0v-11z"
                  />
                </svg>
              {mine ? 'ваш пин' : reported ? 'жалоба отправлена' : confirmStage === 'confirm' ? 'точно жалуемся?' : 'пожаловаться'}
            </button>
          </div>

          {pin.title && <h2 className="closeup__title">{pin.title}</h2>}

          {pin.description && <p className="closeup__description">{pin.description}</p>}

          <div className="closeup__author">
            <Avatar username={pin.author.username} size={30} />
            <button className="mono closeup__author-link" onClick={() => navigate(`/user/${pin.author.username}`)}>
              @{pin.author.username}
            </button>
            {!mine && (
              <button
                className={isFollowing ? 'btn btn--ghost' : 'btn btn--primary'}
                onClick={toggleFollow}
              >
                {isFollowing ? 'вы подписаны' : 'подписаться'}
              </button>
            )}
          </div>

          {pin.repinOf && (
            <p className="mono closeup__repin">репин от @{pin.repinOf.author.username}</p>
          )}

          {pin.tags.length > 0 && (
            <div className="pin__tags">
              {pin.tags.map((t) => (
                <a className="mono pin__tag" key={t.slug} href={`#/search/?tag=${t.slug}`}>
                  #{t.slug}
                </a>
              ))}
            </div>
          )}

          <div className="comments">
            <p className="mono comments__head">комментарии [{comments.length}]</p>
            {comments
              .filter((c) => !c.parentId)
              .map((c) => {
                const replies = comments.filter((r) => r.parentId === c.id)
                return (
                  <div className="comment" key={c.id}>
                    <Avatar username={c.username} size={24} />
                    <div className="comment__col">
                      <span className="mono comment__author">@{c.username}</span>
                      <span className="comment__body">{c.body}</span>
                      <button className="mono comment__reply" onClick={() => setReplyTo(c)}>
                        ответить
                      </button>
                      {replies.map((r) => (
                        <div className="comment comment--reply" key={r.id}>
                          <Avatar username={r.username} size={20} />
                          <div className="comment__col">
                            <span className="mono comment__author">@{r.username}</span>
                            <span className="comment__body">{r.body}</span>
                            <button className="mono comment__reply" onClick={() => setReplyTo(r)}>
                              ответить
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )
              })}
            {comments.length === 0 && <p className="mono comments__empty">пока тишина</p>}
            {replyTo && (
              <p className="mono comment__replying">
                отвечаете @{replyTo.username} · <button className="comment__reply" onClick={() => setReplyTo(null)}>отменить</button>
              </p>
            )}
            <form className="comment__form" onSubmit={submitComment}>
              <input
                className="input"
                placeholder={replyTo ? `ответ @${replyTo.username}` : 'ваш комментарий'}
                maxLength={500}
                value={commentDraft}
                onChange={(e) => setCommentDraft(e.target.value)}
              />
              <button className="btn" disabled={!commentDraft.trim()}>
                {replyTo ? 'ответить' : 'отправить'}
              </button>
            </form>
          </div>

          {error && <p className="mono form__error">{error}</p>}

          {similar.length > 0 && (
            <section className="closeup__similar">
              <p className="mono comments__head">похожие</p>
              <Masonry items={similar.slice(0, 8)} itemHeight={(p) => pinCardHeight(p as Pin)} dense>
                {(p, i) => <PinCard key={(p as Pin).id} pin={p as Pin} safeMode={false} index={i} />}
              </Masonry>
            </section>
          )}
        </div>
      </article>

      {boardOpen && (
        <BoardPicker
          pinId={pin.id}
          onClose={() => setBoardOpen(false)}
        />
      )}
    </div>
  )
}
