const BASE = '/api'

let authToken: string | null = localStorage.getItem('nsfw_token')

export function getToken(): string | null {
  return authToken
}

export function setToken(t: string | null) {
  authToken = t
  if (t) localStorage.setItem('nsfw_token', t)
  else localStorage.removeItem('nsfw_token')
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
  ) {
    super(code)
  }
}

export async function api<T>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(BASE + path, {
    method: opts.method ?? 'GET',
    headers: {
      'content-type': 'application/json',
      ...(authToken ? { authorization: `Bearer ${authToken}` } : {}),
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  })

  if (res.status === 401) {
    setToken(null)
    window.dispatchEvent(new Event('auth:logout'))
    throw new ApiError(401, 'unauthorized')
  }

  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string }).error ?? 'error')
  return data as T
}
