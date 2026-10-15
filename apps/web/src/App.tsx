import { useEffect, useState } from 'react'
import { api, getToken, setToken } from './api'
import type { PublicUser } from '@nsfwterest/shared'
import { Landing } from './pages/Landing'
import { Feed } from './pages/Feed'

export function App() {
  const [user, setUser] = useState<PublicUser | null>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    if (!getToken()) {
      setReady(true)
      return
    }
    api<{ user: PublicUser | null }>('/auth/me')
      .then((r) => setUser(r.user))
      .catch(() => setUser(null))
      .finally(() => setReady(true))
  }, [])

  useEffect(() => {
    const onLogout = () => setUser(null)
    window.addEventListener('auth:logout', onLogout)
    return () => window.removeEventListener('auth:logout', onLogout)
  }, [])

  if (!ready) return null

  // auth-стена: без аккаунта — только лендинг, никакого контента
  if (!user) {
    return (
      <Landing
        onAuthed={(token, u) => {
          setToken(token)
          setUser(u)
        }}
      />
    )
  }

  return (
    <Feed
      user={user}
      onLogout={() => {
        setToken(null)
        setUser(null)
      }}
    />
  )
}
