// in-memory rate limiter: скользящее окно на ключ.
// одного процесса достаточно — api один, состояние в памяти.

const buckets = new Map<string, number[]>()
let sweeps = 0

function sweep(now: number) {
  // раз в 512 проверок выкидываем протухшие вёдра целиком
  if (++sweeps % 512 !== 0) return
  for (const [key, hits] of buckets) {
    if (hits.every((t) => now - t > 3_600_000)) buckets.delete(key)
  }
}

export function rateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now()
  sweep(now)
  const hits = (buckets.get(key) ?? []).filter((t) => now - t < windowMs)
  if (hits.length >= limit) {
    buckets.set(key, hits)
    return false
  }
  hits.push(now)
  buckets.set(key, hits)
  return true
}
