import { useSyncExternalStore } from 'react'

export type Route =
  | { name: 'feed' }
  | { name: 'pin'; id: string }
  | { name: 'user'; username: string }
  | { name: 'boards' }
  | { name: 'board'; id: string }
  | { name: 'search'; q: string; tag: string }
  | { name: 'notifications' }

function computeRoute(hash: string): Route {
  const [pathPart, queryPart] = hash.replace(/^#\/?/, '').split('?')
  const usp = new URLSearchParams(queryPart ?? '')
  const parts = pathPart.split('/').filter(Boolean)
  if (parts[0] === 'pin' && parts[1]) return { name: 'pin', id: parts[1] }
  if (parts[0] === 'user' && parts[1]) return { name: 'user', username: parts[1] }
  if (parts[0] === 'boards') return { name: 'boards' }
  if (parts[0] === 'board' && parts[1]) return { name: 'board', id: parts[1] }
  if (parts[0] === 'notifications') return { name: 'notifications' }
  if (parts[0] === 'search')
    return {
      name: 'search',
      q: parts[1] ? decodeURIComponent(parts[1]) : '',
      tag: (usp.get('tag') ?? '').toLowerCase(),
    }
  return { name: 'feed' }
}

// useSyncExternalStore требует стабильный снапшот: новый объект на каждый
// вызов = бесконечный цикл ре-рендеров. кэшируем по строке хэша.
let lastHash: string | null = null
let lastRoute: Route = { name: 'feed' }

export function parseHash(): Route {
  const h = window.location.hash
  if (h !== lastHash) {
    lastHash = h
    lastRoute = computeRoute(h)
  }
  return lastRoute
}

function subscribe(cb: () => void) {
  window.addEventListener('hashchange', cb)
  return () => window.removeEventListener('hashchange', cb)
}

export function useRoute(): Route {
  return useSyncExternalStore(subscribe, parseHash)
}

export function navigate(to: string) {
  window.location.hash = to.replace(/^#/, '')
}
