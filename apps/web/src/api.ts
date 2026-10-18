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

async function request(path: string, init: RequestInit): Promise<Response> {
  const headers = new Headers(init.headers)
  if (authToken) headers.set('authorization', `Bearer ${authToken}`)
  // content-type только когда есть тело: fastify отвечает 400 на пустой json
  if (init.body && !(init.body instanceof FormData) && !headers.has('content-type'))
    headers.set('content-type', 'application/json')
  return fetch(BASE + path, { ...init, headers })
}

export async function api<T>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  let res: Response
  try {
    res = await request(path, {
      method: opts.method ?? 'GET',
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    })
  } catch {
    // сеть рванула или vite-прокси не отвечает — это не «сервер подавился», а связи нет
    throw new ApiError(0, 'network')
  }

  if (res.status === 401) {
    setToken(null)
    window.dispatchEvent(new Event('auth:logout'))
    throw new ApiError(401, 'unauthorized')
  }

  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string }).error ?? 'error')
  return data as T
}

export async function importPin(
  url: string,
  fields: { title: string; description: string },
): Promise<{ pin: { id: string } }> {
  return api<{ pin: { id: string } }>('/pins/import', {
    method: 'POST',
    body: { url, ...fields },
  })
}

export async function uploadPin(
  file: File,
  fields: { title: string; description: string },
): Promise<string> {
  const fd = new FormData()
  // текстовые поля ДО файла: поля после файла теряются в стриминге multipart
  fd.append('title', fields.title)
  fd.append('description', fields.description)
  fd.append('media', file)
  const res = await request('/pins', { method: 'POST', body: fd })
  const data = (await res.json().catch(() => null)) as { pin?: { id?: string } } | null
  if (res.status === 401) {
    setToken(null)
    window.dispatchEvent(new Event('auth:logout'))
    throw new ApiError(401, 'unauthorized')
  }
  if (!res.ok) {
    const data2 = (await res.json().catch(() => null)) as { error?: string } | null
    if (res.status === 429) throw new ApiError(429, data2?.error ?? 'rate_limited')
    throw new ApiError(res.status, data2?.error ?? 'error')
  }
  if (!data?.pin?.id) {
    throw new ApiError(500, 'error')
  }
  return data.pin.id
}
