// цветной квадрат с инициалами: без картинок, детерминированный цвет из ника
const PALETTE = ['#e5484d', '#f5a524', '#2f9e77', '#5b8def', '#b197fc', '#e0956b', '#7fd1c0', '#c0a6ff']

function hashName(s: string): number {
  let h = 0
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0
  return Math.abs(h)
}

export function Avatar({ username, size = 24 }: { username: string; size?: number }) {
  const color = PALETTE[hashName(username) % PALETTE.length]
  return (
    <span
      className="avatar mono"
      style={{ background: color, width: size, height: size, fontSize: Math.round(size * 0.36) }}
      aria-hidden
    >
      {username.slice(0, 2)}
    </span>
  )
}
