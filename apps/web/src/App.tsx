import { useEffect, useState } from 'react'
import { api, getToken, setToken } from './api'
import type { PublicUser } from '@nsfwterest/shared'
import { Landing } from './pages/Landing'
import { Feed } from './pages/Feed'
import { Closeup } from './pages/Closeup'
import { Profile } from './pages/Profile'
import { Boards, BoardDetail } from './pages/Boards'
import { Search } from './pages/Search'
import { TopBar } from './components/TopBar'
import { UploadModal } from './components/UploadModal'
import { ErrorBoundary } from './components/ErrorBoundary'
import { useRoute } from './router'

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

  return <Shell user={user} onLogout={() => { setToken(null); setUser(null) }} />
}

function Shell({ user, onLogout }: { user: PublicUser; onLogout: () => void }) {
  const route = useRoute()
  const [safeMode, setSafeMode] = useState(() => localStorage.getItem('nsfw_safe') !== '0')
  const [uploadOpen, setUploadOpen] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    localStorage.setItem('nsfw_safe', safeMode ? '1' : '0')
  }, [safeMode])

  // заголовок вкладки по маршруту
  useEffect(() => {
    document.title =
      route.name === 'pin' ? 'nsfwterest · пин'
      : route.name === 'user' ? 'nsfwterest · профиль'
      : route.name === 'boards' ? 'nsfwterest · подборки'
      : route.name === 'board' ? 'nsfwterest · подборка'
      : route.name === 'search' ? 'nsfwterest · поиск'
      : 'nsfwterest'
  }, [route])

  return (
    <div className="app">
      <TopBar
        user={user}
        safeMode={safeMode}
        onSafeMode={setSafeMode}
        onUpload={() => setUploadOpen(true)}
        onLogout={onLogout}
      />

      <ErrorBoundary>
        {route.name === 'feed' && <Feed user={user} safeMode={safeMode} reloadKey={reloadKey} />}
        {route.name === 'pin' && <Closeup id={route.id} user={user} />}
        {route.name === 'user' && <Profile username={route.username} />}
        {route.name === 'boards' && <Boards />}
        {route.name === 'board' && <BoardDetail id={route.id} />}
        {route.name === 'search' && <Search q={route.q} tag={route.tag} safeMode={safeMode} />}
      </ErrorBoundary>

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
