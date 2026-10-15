import { useState, type FormEvent } from 'react'
import { api, ApiError } from '../api'
import type { PublicUser } from '@nsfwterest/shared'

type Mode = 'login' | 'register'

const errorText: Record<string, string> = {
  taken: 'почта или ник уже заняты',
  invalid_credentials: 'неверная почта или пароль',
  bad_request: 'проверь поля: ник 3–24 символа [a-z0-9_], пароль 8+',
  error: 'сервер подавился. попробуй ещё раз',
}

export function Landing({ onAuthed }: { onAuthed: (token: string, user: PublicUser) => void }) {
  const [mode, setMode] = useState<Mode>('register')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const fd = new FormData(e.currentTarget)
    const body =
      mode === 'register'
        ? {
            username: String(fd.get('username') ?? ''),
            email: String(fd.get('email') ?? ''),
            password: String(fd.get('password') ?? ''),
          }
        : {
            email: String(fd.get('email') ?? ''),
            password: String(fd.get('password') ?? ''),
          }
    try {
      const r = await api<{ token: string; user: PublicUser }>(`/auth/${mode}`, {
        method: 'POST',
        body,
      })
      onAuthed(r.token, r.user)
    } catch (err) {
      const code = err instanceof ApiError ? err.code : 'error'
      setError(errorText[code] ?? errorText.error)
      setBusy(false)
    }
  }

  return (
    <div className="landing">
      <header className="landing__top">
        <span className="mono">private build // v0.1</span>
        <span className="mono">18+ // no softeners</span>
      </header>

      <main className="landing__main">
        <section className="landing__brand">
          <h1 className="brand">
            NSFW<span className="brand__accent">*</span>
            <br />
            TEREST
          </h1>
          <p className="mono tagline">
            без ховеров. без цензуры. без сторителлеров.
            <br />
            аккаунт — ключ от ленты. без него здесь только стены.
          </p>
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
            {mode === 'register' && (
              <label className="field">
                <span className="mono field__label">ник [a-z0-9_]</span>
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
            )}
            <label className="field">
              <span className="mono field__label">почта</span>
              <input name="email" type="email" className="input" autoComplete="email" required />
            </label>
            <label className="field">
              <span className="mono field__label">пароль [8+]</span>
              <input
                name="password"
                type="password"
                className="input"
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                required
                minLength={8}
              />
            </label>

            {error && <p className="mono form__error">{error}</p>}

            <button className="btn btn--primary btn--wide" disabled={busy}>
              {busy ? '...' : mode === 'register' ? 'создать аккаунт' : 'войти'}
            </button>
          </form>

          <p className="mono panel__note">контент скрыт, пока нет аккаунта. это вся анкета.</p>
        </section>
      </main>

      <footer className="landing__foot">
        <span className="mono">nsfwterest — 2025</span>
        <span className="mono">сделано вручную. как и всё здесь.</span>
      </footer>
    </div>
  )
}
