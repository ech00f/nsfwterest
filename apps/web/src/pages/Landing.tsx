import { useState, type FormEvent } from 'react'
import { api, ApiError } from '../api'
import type { AuthResponse, PublicUser } from '@nsfwterest/shared'

type Mode = 'login' | 'register'
type Phase = 'form' | 'seed'

const errorText: Record<string, string> = {
  taken: 'этот ник уже занят',
  invalid_credentials: 'ник или фраза неверны',
  bad_request: 'ник: 3–24 символа — латиница, цифры, знак подчёркивания',
  network: 'нет связи с сервером',
  error: 'ошибка сервера, попробуйте ещё раз',
}

export function Landing({ onAuthed }: { onAuthed: (token: string, user: PublicUser) => void }) {
  const [mode, setMode] = useState<Mode>('register')
  const [phase, setPhase] = useState<Phase>('form')
  const [seed, setSeed] = useState<{ mnemonic: string; token: string; user: PublicUser } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const fd = new FormData(e.currentTarget)
    const body =
      mode === 'register'
        ? { username: String(fd.get('username') ?? '').trim() }
        : {
            username: String(fd.get('username') ?? '').trim(),
            mnemonic: String(fd.get('mnemonic') ?? ''),
          }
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
            Визуальный пинборд для взрослого контента. Собирайте находки в борды, находите новое по
            тегам и подписывайтесь на авторов, чей вкус вам близок. Всё сохранённое приватно по
            умолчанию — публичным становится только то, что вы сами решили показать.
          </p>
          <ul className="mono landing__features">
            <li>борды приватны по умолчанию</li>
            <li>вход по фразе-сиду — почта не нужна</li>
            <li>sensitive-разметка и safe mode</li>
          </ul>
        </section>

        <section className="landing__panel">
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

          <form className="form" onSubmit={submit}>
            <label className="field">
              <span className="mono field__label">ник</span>
              <input
                name="username"
                className="input"
                autoComplete="username"
                required
                minLength={3}
                maxLength={24}
                pattern="[a-z0-9_]+"
              />
            </label>

            {mode === 'login' && (
              <label className="field">
                <span className="mono field__label">фраза-сид [12 слов]</span>
                <textarea
                  name="mnemonic"
                  className="input input--area"
                  rows={2}
                  required
                  placeholder="слово слово слово …"
                />
              </label>
            )}

            {error && <p className="mono form__error">{error}</p>}

            <button className="btn btn--primary btn--wide" disabled={busy}>
              {busy ? '...' : mode === 'register' ? 'создать аккаунт' : 'войти'}
            </button>
          </form>

          <p className="mono panel__note">
            {mode === 'register'
              ? 'аккаунт — это ник и фраза из 12 слов. фраза показывается один раз: сохраните её, восстановления нет.'
              : 'нет аккаунта — создайте: нужен только ник.'}
          </p>
        </section>
      </main>

      <footer className="landing__foot">
        <span className="mono">© 2025 nsfwterest</span>
        <span className="mono">18+ · продолжая, вы подтверждаете совершеннолетие</span>
      </footer>
    </div>
  )
}
