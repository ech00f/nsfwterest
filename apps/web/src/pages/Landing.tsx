import { useEffect, useRef, useState, type FormEvent } from 'react'

// публичный ключ виджета cloudflare turnstile (секретный — только на сервере)
const TURNSTILE_SITEKEY = '0x4AAAAAAFZemxU7Ju1pez23'
import { api, ApiError } from '../api'
import type { AuthResponse, PublicUser } from '@nsfwterest/shared'

type Mode = 'login' | 'register'
type Phase = 'form' | 'seed'

const NICK_RE = /^[a-z0-9_]{3,24}$/

const errorText: Record<string, string> = {
  taken: 'этот ник уже занят',
  invalid_credentials: 'ник или фраза неверны',
  bad_request: 'ник: 3–24 символа — латиница, цифры, знак подчёркивания',
  network: 'нет связи с сервером',
  rate_limited: 'слишком много попыток — подожди немного',
  error: 'ошибка сервера, попробуйте ещё раз',
}

function nickError(raw: string): string | null {
  if (raw.length < 3 || raw.length > 24) return 'ник: от 3 до 24 символов'
  if (!NICK_RE.test(raw)) return 'ник: только строчная латиница, цифры и _ — без кириллицы и пробелов'
  return null
}

export function Landing({ onAuthed }: { onAuthed: (token: string, user: PublicUser) => void }) {
  const [mode, setMode] = useState<Mode>('register')
  const [ageOk, setAgeOk] = useState(() => localStorage.getItem('nsfw_age_ok') === '1')
  const [phase, setPhase] = useState<Phase>('form')
  const [cfToken, setCfToken] = useState('')
  const cfBoxRef = useRef<HTMLDivElement>(null)
  const [seed, setSeed] = useState<{ mnemonic: string; token: string; user: PublicUser } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (phase !== 'form' || !ageOk || mode !== 'register' || !cfBoxRef.current) return
    // официальный тестовый sitekey cloudflare (всегда проходит) — чтобы локальная
    // разработка не зависела от домена виджета
    const sitekey = location.hostname === 'localhost' ? '1x00000000000000000000AA' : TURNSTILE_SITEKEY
    const w = window as unknown as { turnstile?: { render: (el: HTMLElement, o: Record<string, unknown>) => string } }
    if (w.turnstile) {
      if (!cfBoxRef.current.childElementCount) w.turnstile.render(cfBoxRef.current, { sitekey, callback: setCfToken })
      return
    }
    const timer = setInterval(() => {
      const tt = (window as unknown as { turnstile?: { render: (el: HTMLElement, o: Record<string, unknown>) => string } }).turnstile
      if (tt && cfBoxRef.current && !cfBoxRef.current.childElementCount) {
        tt.render(cfBoxRef.current, { sitekey, callback: setCfToken })
        clearInterval(timer)
      }
    }, 300)
    return () => clearInterval(timer)
  }, [phase, ageOk, mode])

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError(null)
    const fd = new FormData(e.currentTarget)
    const username = String(fd.get('username') ?? '').trim().toLowerCase()

    // своя валидация вместо нативной: нативная блокирует отправку молча
    const nickProblem = nickError(username)
    if (nickProblem) {
      setError(nickProblem)
      return
    }

    if (mode === 'register' && !cfToken) {
      setError('проверка cloudflare ещё не прошла — секунду')
      return
    }

    let body: Record<string, string>
    if (mode === 'register') {
      // company — honeypot: скрытое поле, боты его заполняют
      body = { username, company: String(fd.get('company') ?? ''), turnstileToken: cfToken }
    } else {
      const mnemonic = String(fd.get('mnemonic') ?? '').trim()
      if (mnemonic.split(/\s+/).length !== 12) {
        setError('фраза состоит из 12 слов через пробел')
        return
      }
      body = { username, mnemonic }
    }

    setBusy(true)
    try {
      const r = await api<AuthResponse>(`/auth/${mode}`, { method: 'POST', body })
      if (r.mnemonic) {
        setSeed({ mnemonic: r.mnemonic, token: r.token, user: r.user })
        setPhase('seed')
      } else {
        onAuthed(r.token, r.user)
      }
    } catch (err) {
      const code = err instanceof ApiError ? err.code : 'error'
      setError(errorText[code] ?? errorText.error)
      setBusy(false)
    }
  }

  async function copySeed() {
    if (!seed) return
    await navigator.clipboard.writeText(seed.mnemonic)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  if (phase === 'seed' && seed) {
    const words = seed.mnemonic.split(' ')
    return (
      <div className="landing">
        <header className="landing__top">
          <span className="mono">nsfwterest</span>
          <span className="mono">18+</span>
        </header>
        <main className="landing__main landing__main--narrow">
          <section className="landing__panel landing__panel--wide">
            <p className="mono seed__label">фраза-сид для @{seed.user.username}</p>
            <div className="seed__grid">
              {words.map((w, i) => (
                <div className="seed__word" key={i}>
                  <span className="mono seed__num">{String(i + 1).padStart(2, '0')}</span>
                  <span className="seed__text">{w}</span>
                </div>
              ))}
            </div>
            <p className="mono seed__warn">
              запишите эти 12 слов и храните вне этого устройства. фраза — единственный ключ от
              аккаунта: без неё вход невозможен, восстановления нет.
            </p>
            <div className="seed__actions">
              <button className="btn btn--ghost" onClick={copySeed}>
                {copied ? 'скопировано' : 'скопировать'}
              </button>
              <button
                className="btn btn--primary"
                onClick={() => onAuthed(seed.token, seed.user)}
              >
                я записал фразу — в ленту
              </button>
            </div>
          </section>
        </main>
      </div>
    )
  }

  return (
    <div className="landing">
      <header className="landing__top">
        <span className="mono">nsfwterest</span>
        <span className="mono">18+</span>
      </header>

      <main className="landing__main">
        <section className="landing__brand">
          <h1 className="brand">
            NSFW<span className="brand__accent">*</span>
            <br />
            TEREST
          </h1>
          <p className="landing__lede">
            Визуальный пинборд для взрослого контента. Собирайте находки в подборки, находите новое по
            тегам и подписывайтесь на авторов, чей вкус вам близок. Всё сохранённое приватно по
            умолчанию — публичным становится только то, что вы сами решили показать.
          </p>
          <ul className="mono landing__features">
            <li>подборки приватны по умолчанию</li>
            <li>вход по фразе-сиду — почта не нужна</li>
            <li>sensitive-разметка и safe mode</li>
          </ul>
        </section>

        <section className="landing__panel">
          {!ageOk && (
            <div className="agegate">
              <p className="mono agegate__head">18+</p>
              <p className="mono agegate__text">
                сайт содержит контент для взрослых. вход — только после подтверждения возраста.
              </p>
              <button
                className="btn agegate__btn"
                onClick={() => {
                  localStorage.setItem('nsfw_age_ok', '1')
                  setAgeOk(true)
                }}
              >
                мне 18 или больше — войти
              </button>
            </div>
          )}
          {ageOk && (
          <>
          <div className="tabs">
            <button
              className={mode === 'register' ? 'tab tab--on' : 'tab'}
              onClick={() => setMode('register')}
            >
              регистрация
            </button>
            <button
              className={mode === 'login' ? 'tab tab--on' : 'tab'}
              onClick={() => setMode('login')}
            >
              вход
            </button>
          </div>

          <form className="form" onSubmit={submit} noValidate>
            {/* honeypot от ботов: скрыт от людей, боты заполняют всё */}
            <input
              type="text"
              name="company"
              style={{ display: 'none' }}
              tabIndex={-1}
              autoComplete="off"
              aria-hidden="true"
            />
            <label className="field">
              <span className="mono field__label">ник [a-z0-9_, сам станет строчным]</span>
              <input
                name="username"
                className="input"
                autoComplete="username"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                maxLength={24}
                style={{ textTransform: 'lowercase' }}
              />
            </label>

            {mode === 'login' && (
              <label className="field">
                <span className="mono field__label">фраза-сид [12 слов]</span>
                <textarea
                  name="mnemonic"
                  className="input input--area"
                  rows={2}
                  placeholder="слово слово слово …"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  style={{ textTransform: 'lowercase' }}
                />
              </label>
            )}

            {error && <p className="mono form__error">{error}</p>}

            {mode === 'register' && (

              <div className="cfbox">

                <div ref={cfBoxRef} className="cfbox__slot" />

                <p className="mono cfbox__hint">проверка cloudflare — невидимая, если вы человек</p>

              </div>

            )}


            <button className="btn btn--primary btn--wide" disabled={busy}>
              {busy ? '...' : mode === 'register' ? 'создать аккаунт' : 'войти'}
            </button>
          </form>

          <p className="mono panel__note">
            {mode === 'register'
              ? 'аккаунт — это ник и фраза из 12 слов. фраза показывается один раз: сохраните её, восстановления нет.'
              : 'нет аккаунта — создайте: нужен только ник.'}
          </p>
          </>
          )}
        </section>
      </main>

      <footer className="landing__foot">
        <span className="mono">© 2025 nsfwterest</span>
        <span className="mono">18+ · продолжая, вы подтверждаете совершеннолетие</span>
      </footer>
    </div>
  )
}
