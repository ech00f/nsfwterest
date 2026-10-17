// админ-бот nsfwterest: модерация, статы, баны, бэкапы, сервер.
// запуск: pnpm --filter api exec tsx scripts/admin-bot.ts
// env: TELEGRAM_BOT_TOKEN, ADMIN_CHAT_ID, API_URL (опционально)
import { execSync, execFileSync } from 'node:child_process'
import { readFileSync, existsSync, statSync, unlinkSync, readdirSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { prisma } from '../src/db'

const TOKEN = process.env.TELEGRAM_BOT_TOKEN ?? ''
const ADMIN_CHAT = process.env.ADMIN_CHAT_ID ?? ''
const API_URL = process.env.API_URL ?? 'http://127.0.0.1:4000'
const DOMAIN = process.env.PUBLIC_URL ?? 'https://nsfwterest.xyz'
const STORAGE = path.resolve(process.cwd(), 'storage')
const BACKUP_DIR = '/root/nsfwterest-backups'

if (!TOKEN || !ADMIN_CHAT) {
  console.error('нужны TELEGRAM_BOT_TOKEN и ADMIN_CHAT_ID в env')
  process.exit(1)
}

// ---------- telegram ----------

async function tg(method: string, params: Record<string, unknown>) {
  const res = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(params),
  })
  return (await res.json()) as { ok: boolean; result?: unknown; description?: string }
}

type Btn = { text: string; callback_data: string }
type Keyboard = { inline_keyboard: Btn[][] }
const kb = (rows: Btn[][]): Keyboard => ({ inline_keyboard: rows })

async function sendText(text: string, keyboard?: Keyboard) {
  await tg('sendMessage', {
    chat_id: ADMIN_CHAT,
    text,
    ...(keyboard ? { reply_markup: keyboard } : {}),
  })
}

// меню — текст, карточки пинов — фото с подписью: редактируем то, что есть
async function tgEdit(messageId: number, text: string, keyboard?: Keyboard) {
  const params = {
    chat_id: ADMIN_CHAT,
    message_id: messageId,
    ...(keyboard ? { reply_markup: keyboard } : {}),
  }
  const asText = await tg('editMessageText', { ...params, text })
  if (asText.ok) return
  const asCaption = await tg('editMessageCaption', { ...params, caption: text })
  if (!asCaption.ok) {
    // не текст и не подпись (например, стикер) — шлём новым сообщением
    await sendText(text, keyboard)
  }
}

async function sendFileTg(method: 'sendPhoto' | 'sendDocument', file: string, caption: string) {
  const buf = readFileSync(file)
  const fd = new FormData()
  fd.append('chat_id', ADMIN_CHAT)
  fd.append('caption', caption)
  fd.append(method === 'sendPhoto' ? 'photo' : 'document', new Blob([new Uint8Array(buf)]), path.basename(file))
  const res = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, { method: 'POST', body: fd })
  return (await res.json()) as { ok: boolean; result?: { message_id: number } }
}

// ---------- карточки пинов ----------

const PIN_FULL = {
  author: { select: { username: true } },
  tags: { include: { tag: { select: { label: true } } } },
  _count: { select: { likes: true, comments: true } },
}

type FullPin = {
  id: string
  authorId: string
  title: string | null
  description: string | null
  isSensitive: boolean
  reportsCount: number
  createdAt: Date
  mediaPath: string
  author: { username: string }
  _count: { likes: number; comments: number }
  tags: { tag: { label: string } }[]
}

function pinCaption(p: FullPin, note?: string) {
  return [
    ...(note ? [note, ''] : []),
    `«${p.title ?? '(без названия)'}»`,
    `автор: @${p.author.username}`,
    p.description ? `описание: ${p.description.slice(0, 200)}` : null,
    `жалоб: ${p.reportsCount}${p.reportsCount >= 5 ? ' (СКРЫТ)' : ''}`,
    `лайков: ${p._count.likes} · комментов: ${p._count.comments}`,
    p.isSensitive ? 'sensitive: да' : null,
    p.tags.length ? `теги: ${p.tags.map((t) => t.tag.label).join(', ')}` : null,
    `создан: ${p.createdAt.toISOString().slice(0, 16).replace('T', ' ')}`,
    `id: ${p.id}`,
  ]
    .filter(Boolean)
    .join('\n')
}

function pinKeyboard(p: { id: string; isSensitive: boolean; reportsCount: number; author: { username: string } }): Keyboard {
  const rows: Btn[][] = [
    [
      { text: '🗑 удалить', callback_data: `pin:${p.id}:del` },
      { text: p.reportsCount >= 5 ? '↩ вернуть' : '🙈 скрыть', callback_data: `pin:${p.id}:unhide` },
    ],
    [
      { text: p.isSensitive ? '☀ снять sensitive' : '🔒 sensitive', callback_data: `pin:${p.id}:sens` },
      { text: `✏ title`, callback_data: `pin:${p.id}:title` },
    ],
    [
      { text: `👤 @${p.author.username}`, callback_data: `u:${p.author.username}:card` },
      { text: '💬 комменты', callback_data: `pin:${p.id}:comments` },
      { text: `🚫 бан`, callback_data: `pin:${p.id}:ban` },
    ],
    [{ text: '⬅ меню', callback_data: 'menu' }],
  ]
  return kb(rows)
}

async function getPin(id: string) {
  return (await prisma.pin.findUnique({ where: { id }, include: PIN_FULL })) as FullPin | null
}

async function sendPinCard(id: string, note?: string) {
  const pin = await getPin(id)
  if (!pin) return sendText('пин не найден')
  const file = path.join(STORAGE, pin.mediaPath.replace('/media/', ''))
  const caption = pinCaption(pin, note)
  if (existsSync(file) && statSync(file).size < 45_000_000) {
    const r = await sendFileTg('sendPhoto', file, caption)
    if (r.ok && r.result) {
      await tg('editMessageReplyMarkup', {
        chat_id: ADMIN_CHAT,
        message_id: r.result.message_id,
        reply_markup: pinKeyboard(pin),
      })
      return
    }
  }
  await sendText(caption, pinKeyboard(pin))
}

// ---------- меню ----------

const MAIN_MENU: Keyboard = kb([
  [
    { text: '📊 статы', callback_data: 'stats' },
    { text: '📅 7 дней', callback_data: 'week' },
  ],
  [
    { text: '🚨 жалобы', callback_data: 'pg:reports:0' },
    { text: '🙈 скрытые', callback_data: 'pg:hidden:0' },
  ],
  [
    { text: '🖼 свежие пины', callback_data: 'pg:fresh:0' },
    { text: '👥 юзеры', callback_data: 'pg:users:0' },
  ],
  [
    { text: '🔎 пин', callback_data: 'pinsearch' },
    { text: '🏷 теги', callback_data: 'tags' },
  ],
  [
    { text: '🖥 сервер', callback_data: 'server' },
    { text: '💾 бэкапы', callback_data: 'backups' },
  ],
])

// ---------- разделы ----------

async function sectionStats() {
  const [users, pins, likes, comments, reports, boards, follows, notifs, banned] = await Promise.all([
    prisma.user.count(),
    prisma.pin.count(),
    prisma.like.count(),
    prisma.comment.count(),
    prisma.report.count(),
    prisma.board.count(),
    prisma.follow.count(),
    prisma.notification.count(),
    prisma.user.count({ where: { banned: true } }),
  ])
  const dayStart = new Date()
  dayStart.setHours(0, 0, 0, 0)
  const [newUsers, newPins, newReports] = await Promise.all([
    prisma.user.count({ where: { createdAt: { gte: dayStart } } }),
    prisma.pin.count({ where: { createdAt: { gte: dayStart } } }),
    prisma.report.count({ where: { createdAt: { gte: dayStart } } }),
  ])
  await sendText(
    [
      '📊 nsfwterest',
      `юзеров: ${users} (+${newUsers} сегодня)${banned ? ` · 🚫 банов: ${banned}` : ''}`,
      `пинов: ${pins} (+${newPins})`,
      `лайков: ${likes} · комментов: ${comments}`,
      `жалоб всего: ${reports} (+${newReports})`,
      `бордов: ${boards} · подписок: ${follows} · уведомлений: ${notifs}`,
    ].join('\n'),
    MAIN_MENU,
  )
}

async function sectionWeek() {
  const days: string[] = []
  for (let i = 6; i >= 0; i--) {
    const start = new Date()
    start.setDate(start.getDate() - i)
    start.setHours(0, 0, 0, 0)
    const end = new Date(start)
    end.setDate(end.getDate() + 1)
    const [u, p, r] = await Promise.all([
      prisma.user.count({ where: { createdAt: { gte: start, lt: end } } }),
      prisma.pin.count({ where: { createdAt: { gte: start, lt: end } } }),
      prisma.report.count({ where: { createdAt: { gte: start, lt: end } } }),
    ])
    const label = start.toISOString().slice(5, 10)
    days.push(`${label}  юзеры +${u} · пины +${p}${r ? ` · 🚨 +${r}` : ''}`)
  }
  await sendText(['📅 последние 7 дней', '', ...days].join('\n'), MAIN_MENU)
}

// пагинированные списки: жалобы / скрытые / свежие / юзеры
const PAGE_SIZE = 3

async function pageReports(page: number, editId?: number) {
  const pins = await prisma.pin.findMany({
    where: { reportsCount: { gt: 0, lt: 5 } },
    orderBy: { reportsCount: 'desc' },
    skip: page * PAGE_SIZE,
    take: PAGE_SIZE + 1,
  })
  const more = pins.length > PAGE_SIZE
  const slice = pins.slice(0, PAGE_SIZE)
  if (!slice.length && page === 0) {
    const text = '🚨 очередь жалоб пуста'
    return editId ? tgEdit(editId, text, MAIN_MENU) : sendText(text, MAIN_MENU)
  }
  const header = `🚨 жалобы, страница ${page + 1}${more ? '' : ' (конец)'}`
  if (editId) await tgEdit(editId, header)
  else await sendText(header)
  for (const p of slice) await sendPinCard(p.id)
  if (more) await sendText('ещё?', kb([[{ text: '➡ ещё', callback_data: `pg:reports:${page + 1}` }]]))
}

async function pageHidden(page: number, editId?: number) {
  const pins = await prisma.pin.findMany({
    where: { reportsCount: { gte: 5 } },
    orderBy: { reportsCount: 'desc' },
    skip: page * PAGE_SIZE,
    take: PAGE_SIZE + 1,
  })
  const more = pins.length > PAGE_SIZE
  const slice = pins.slice(0, PAGE_SIZE)
  if (!slice.length && page === 0) {
    const text = '🙈 скрытых пинов нет'
    return editId ? tgEdit(editId, text, MAIN_MENU) : sendText(text, MAIN_MENU)
  }
  const header = `🙈 скрытые, страница ${page + 1}${more ? '' : ' (конец)'}`
  if (editId) await tgEdit(editId, header)
  else await sendText(header)
  for (const p of slice) await sendPinCard(p.id)
  if (more) await sendText('ещё?', kb([[{ text: '➡ ещё', callback_data: `pg:hidden:${page + 1}` }]]))
}

async function pageFresh(page: number, editId?: number) {
  const pins = await prisma.pin.findMany({
    orderBy: { createdAt: 'desc' },
    skip: page * PAGE_SIZE,
    take: PAGE_SIZE + 1,
    select: { id: true },
  })
  const more = pins.length > PAGE_SIZE
  const slice = pins.slice(0, PAGE_SIZE)
  if (!slice.length && page === 0) {
    const text = 'пинов нет'
    return editId ? tgEdit(editId, text, MAIN_MENU) : sendText(text, MAIN_MENU)
  }
  const header = `🖼 свежие пины, страница ${page + 1}${more ? '' : ' (конец)'}`
  if (editId) await tgEdit(editId, header)
  else await sendText(header)
  for (const p of slice) await sendPinCard(p.id)
  if (more) await sendText('ещё?', kb([[{ text: '➡ ещё', callback_data: `pg:fresh:${page + 1}` }]]))
}

async function pageUsers(page: number, editId?: number) {
  const users = await prisma.user.findMany({
    orderBy: { createdAt: 'desc' },
    skip: page * 5,
    take: 6,
    select: { username: true, banned: true, _count: { select: { pins: true } } },
  })
  const more = users.length > 5
  const slice = users.slice(0, 5)
  if (!slice.length && page === 0) {
    const text = 'юзеров нет'
    return editId ? tgEdit(editId, text, MAIN_MENU) : sendText(text, MAIN_MENU)
  }
  const lines = slice.map(
    (u) => `${u.banned ? '🚫' : '·'} @${u.username} — ${u._count.pins} пинов`,
  )
  const nav: Btn[] = []
  if (more) nav.push({ text: '➡ ещё', callback_data: `pg:users:${page + 1}` })
  const text = ['👥 юзеры', ...lines, '', 'кликни ник — карточка'].join('\n')
  const rows: Btn[][] = [
    ...slice.map((u) => [{ text: `${u.banned ? '🚫' : '👤'} @${u.username}`, callback_data: `u:${u.username}:card` }]),
  ]
  if (nav.length) rows.push(nav)
  rows.push([{ text: '⬅ меню', callback_data: 'menu' }])
  if (editId) await tgEdit(editId, text, kb(rows))
  else await sendText(text, kb(rows))
}

async function userCard(nick: string, editId?: number) {
  const u = await prisma.user.findUnique({
    where: { username: nick },
    include: { _count: { select: { pins: true, likes: true, comments: true, followers: true, following: true } } },
  })
  if (!u) return editId ? tgEdit(editId, `@${nick} не найден`, MAIN_MENU) : sendText(`@${nick} не найден`, MAIN_MENU)
  const reportsAgainst = await prisma.report.count({
    where: { pin: { author: { username: nick } } },
  })
  const text = [
    `👤 @${u.username}${u.banned ? ' 🚫 ЗАБАНЕН' : ''}`,
    `с нами с ${u.createdAt.toISOString().slice(0, 10)}`,
    `пинов: ${u._count.pins} · лайков: ${u._count.likes} · комментов: ${u._count.comments}`,
    `подписчиков: ${u._count.followers} · подписок: ${u._count.following}`,
    reportsAgainst ? `🚨 жалоб на его пины: ${reportsAgainst}` : null,
    u.bio ? `био: ${u.bio}` : null,
    `id: ${u.id}`,
  ]
    .filter(Boolean)
    .join('\n')
  const keyboard = kb([
    [
      u.banned
        ? { text: '✅ разбанить', callback_data: `u:${u.username}:unban` }
        : { text: '🚫 забанить', callback_data: `u:${u.username}:ban` },
      { text: '🖼 пины', callback_data: `u:${u.username}:pins` },
    ],
    [
      { text: '🔒 все пины в sensitive', callback_data: `u:${u.username}:sensall` },
      { text: '💣 удалить', callback_data: `u:${u.username}:del` },
    ],
    [{ text: '⬅ меню', callback_data: 'menu' }],
  ])
  if (editId) await tgEdit(editId, text, keyboard)
  else await sendText(text, keyboard)
}

async function userPins(nick: string) {
  const pins = await prisma.pin.findMany({
    where: { author: { username: nick } },
    orderBy: { createdAt: 'desc' },
    take: PAGE_SIZE,
    select: { id: true },
  })
  if (!pins.length) return sendText(`у @${nick} нет пинов`)
  await sendText(`пины @${nick}: последние ${pins.length}`)
  for (const p of pins) await sendPinCard(p.id)
}

async function pinComments(pinId: string, editId?: number) {
  const pin = await getPin(pinId)
  if (!pin) return
  const comments = await prisma.comment.findMany({
    where: { pinId },
    orderBy: { createdAt: 'desc' },
    take: 5,
    include: { user: { select: { username: true } } },
  })
  if (!comments.length) {
    return editId ? tgEdit(editId, '💬 комментов нет', pinKeyboard(pin)) : sendText('💬 комментов нет', pinKeyboard(pin))
  }
  const lines = comments.map(
    (c) => `@${c.user.username}: ${c.body.slice(0, 80)}\n[${c.createdAt.toISOString().slice(5, 16).replace('T', ' ')}] 💣 /cm_${c.id.slice(0, 8)}`,
  )
  const text = [`💬 «${pin.title ?? pin.id}», последние ${comments.length}`, '', ...lines].join('\n')
  if (editId) await tgEdit(editId, text, pinKeyboard(pin))
  else await sendText(text, pinKeyboard(pin))
}

async function sectionPinSearch(query: string) {
  const pins = await prisma.pin.findMany({
    where: {
      OR: [
        { id: query },
        { title: { contains: query, mode: 'insensitive' } },
        { description: { contains: query, mode: 'insensitive' } },
      ],
    },
    orderBy: { createdAt: 'desc' },
    take: PAGE_SIZE,
    select: { id: true },
  })
  if (!pins.length) return sendText(`по «${query}» ничего`)
  for (const p of pins) await sendPinCard(p.id)
}

async function sectionTags() {
  const rows = await prisma.$queryRaw<{ label: string; cnt: bigint }[]>`
    SELECT t."label", COUNT(*)::bigint AS cnt
    FROM "Tag" t JOIN "PinTag" pt ON pt."tagId" = t."id"
    GROUP BY t."id" ORDER BY cnt DESC LIMIT 20
  `
  await sendText(
    '🏷 теги:\n' + rows.map((r, i) => `${i + 1}. ${r.label} — ${Number(r.cnt)}`).join('\n'),
    MAIN_MENU,
  )
}

async function topReporters() {
  const rows = await prisma.$queryRaw<{ username: string; cnt: bigint }[]>`
    SELECT u."username", COUNT(*)::bigint AS cnt
    FROM "Report" r JOIN "User" u ON u."id" = r."userId"
    GROUP BY u."id" ORDER BY cnt DESC LIMIT 5
  `
  if (!rows.length) return sendText('жалобщиков нет — тишина', MAIN_MENU)
  await sendText(
    '🕵 топ жалобщиков:\n' + rows.map((r, i) => `${i + 1}. @${r.username} — ${Number(r.cnt)}`).join('\n'),
    MAIN_MENU,
  )
}

// ---------- сервер ----------

function sh(cmd: string): string {
  try {
    return execSync(cmd, { timeout: 15_000, encoding: 'utf-8' }).trim()
  } catch (e) {
    return 'ошибка: ' + (e as Error).message.split('\n')[0].slice(0, 80)
  }
}

async function sectionServer() {
  let health = 'мёртв'
  let ready = '—'
  try {
    const h = await fetch(`${API_URL}/health`, { signal: AbortSignal.timeout(4000) })
    health = h.ok ? 'жив' : `болен (${h.status})`
    const r = await fetch(`${API_URL}/readyz`, { signal: AbortSignal.timeout(4000) })
    ready = (await r.json() as { ok?: boolean }).ok ? 'база отвечает' : 'база не отвечает'
  } catch {}
  let domain = '—'
  try {
    const d = await fetch(`${DOMAIN}/health`, { signal: AbortSignal.timeout(6000) })
    domain = d.ok ? 'домен жив' : `домен болен (${d.status})`
  } catch {
    domain = 'домен не отвечает'
  }
  const disk = sh("df -h / | tail -1 | awk '{print $3 \"/\" $2 \" (\" $5 \")\"}'")
  const mem = sh("free -m | awk 'NR==2 {print $3 \" МБ из \" $2 \" МБ\"}'")
  const up = process.uptime()
  await sendText(
    [
      '🖥 сервер',
      `api (localhost): ${health}`,
      `база: ${ready}`,
      `${DOMAIN}: ${domain}`,
      `диск: ${disk}`,
      `память: ${mem}`,
      `uptime бота: ${Math.floor(up / 86400)}д ${Math.floor(up / 3600) % 24}ч ${Math.floor(up / 60) % 60}м`,
    ].join('\n'),
    kb([
      [
        { text: '🔄 рестарт api', callback_data: 'restart' },
        { text: '🧹 пересчитать жалобы', callback_data: 'resync' },
      ],
      [{ text: '🤖 перетегировать все пины', callback_data: 'retag' }],
      [{ text: '📜 лог ошибок api', callback_data: 'logs' }],
      [{ text: '⬅ меню', callback_data: 'menu' }],
    ]),
  )
}

async function sectionLogs() {
  const out = sh(`journalctl -u nsfwterest-api --since '2 hours ago' --no-pager -o cat 2>/dev/null | grep -iE '"level":(40|50|60)' | tail -12`)
  await sendText(
    out ? '📜 ошибки/warn api за 2 часа:\n\n' + out.slice(-3000) : '📜 за 2 часа — чисто, ни одного warn/error',
    kb([[{ text: '⬅ сервер', callback_data: 'server' }]]),
  )
}

async function doRestart() {
  try {
    execFileSync('systemctl', ['restart', 'nsfwterest-api'], { timeout: 30_000 })
    await sendText('🔄 api перезапущен')
  } catch (e) {
    await sendText(`рестарт не удался: ${(e as Error).message.slice(0, 120)}`)
  }
}

async function doRetag() {
  try {
    execSync(
      'cd /root/nsfwterest_project/apps/api && /root/.local/share/pnpm/bin/pnpm exec tsx scripts/retag.ts > /tmp/retag.log 2>&1 &',
      { timeout: 5_000 },
    )
    await sendText('🤖 перетег запущен в фоне — результаты смотри в логе /tmp/retag.log, после окончания fresh-пины покажут новые теги')
  } catch (e) {
    await sendText(`перетег не запустился: ${(e as Error).message.slice(0, 120)}`)
  }
}

async function doResync() {
  const n = await prisma.$executeRaw`
    UPDATE "Pin" p SET "reportsCount" = (SELECT COUNT(*) FROM "Report" r WHERE r."pinId" = p."id")
  `
  await sendText(`🧹 счётчики жалоб пересчитаны (строк затронуто: ${n})`, MAIN_MENU)
}

// ---------- бэкапы ----------

function makeBackupFile(): string | null {
  try {
    mkdirSync(BACKUP_DIR, { recursive: true })
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
    const file = path.join(BACKUP_DIR, `nsfw-${stamp}.sql`)
    execSync(`docker exec nsfwterest-db pg_dump -U nsfwterest nsfwterest > ${file}`, { timeout: 120_000 })
    // ротация: держим 7 последних
    const files = readdirSync(BACKUP_DIR).filter((f) => f.endsWith('.sql')).sort()
    while (files.length > 7) {
      unlinkSync(path.join(BACKUP_DIR, files.shift()!))
    }
    return file
  } catch (e) {
    console.error('backup failed', e)
    return null
  }
}

function listBackups(): string[] {
  if (!existsSync(BACKUP_DIR)) return []
  return readdirSync(BACKUP_DIR).filter((f) => f.endsWith('.sql')).sort().reverse()
}

async function doBackupNow() {
  const file = makeBackupFile()
  if (!file) return sendText('бэкап не удался — смотри логи бота')
  const size = statSync(file).size
  if (size < 45_000_000) {
    const ok = await sendFileTg('sendDocument', file, `💾 свежий бэкап, ${Math.round(size / 1024)} кб`)
    await sendText(ok.ok ? 'бэкап в чате' : 'файл не пролез в тг (лимит 50 мб), лежит на сервере')
  } else {
    await sendText(`бэкап ${Math.round(size / 1024 / 1024)} мб — на сервере: ${file} (в тг не влезет)`)
  }
}

async function sectionBackups() {
  const files = listBackups()
  if (!files.length) {
    return sendText('💾 бэкапов пока нет', kb([[{ text: 'сделать сейчас', callback_data: 'backup' }], [{ text: '⬅ меню', callback_data: 'menu' }]]))
  }
  const rows: Btn[][] = files.map((f, i) => {
    const size = Math.round(statSync(path.join(BACKUP_DIR, f)).size / 1024)
    const label = f.replace('nsfw-', '').replace('.sql', '').slice(0, 16).replace(/-/g, ':').replace(/(..):(..):(..):(..):(..):(..)/, '$1-$2-$3 $4:$5')
    return [{ text: `📄 ${label} · ${size} кб`, callback_data: `bk:${i}` }]
  })
  rows.push([{ text: '🆕 сделать свежий', callback_data: 'backup' }])
  rows.push([{ text: '⬅ меню', callback_data: 'menu' }])
  await sendText(`💾 архив бэкапов: ${files.length} (хранятся 7 последних)`, kb(rows))
}

async function sendBackupByIndex(i: number) {
  const files = listBackups()
  if (!files[i]) return sendText('такого бэкапа нет')
  const file = path.join(BACKUP_DIR, files[i])
  const size = statSync(file).size
  if (size < 45_000_000) {
    const ok = await sendFileTg('sendDocument', file, `💾 ${files[i]}, ${Math.round(size / 1024)} кб`)
    if (!ok.ok) await sendText('не пролез в тг — на сервере ' + file)
  } else {
    await sendText(`${files[i]} — ${Math.round(size / 1024 / 1024)} мб, на сервере: ${file}`)
  }
}

// ---------- роутинг ----------

let state: { mode: 'idle' | 'nick' | 'pinsearch' | 'title'; arg?: string } = { mode: 'idle' }

async function routeCallback(data: string, msgId: number) {
  // пагинация
  if (data.startsWith('pg:')) {
    const [, section, pageStr] = data.split(':')
    const page = Number(pageStr)
    if (section === 'reports') return pageReports(page, msgId)
    if (section === 'hidden') return pageHidden(page, msgId)
    if (section === 'fresh') return pageFresh(page, msgId)
    if (section === 'users') return pageUsers(page, msgId)
  }
  if (data === 'menu') {
    state = { mode: 'idle' }
    return tgEdit(msgId, 'админка nsfwterest', MAIN_MENU)
  }
  if (data === 'stats') return sectionStats()
  if (data === 'week') return sectionWeek()
  if (data === 'tags') return sectionTags()
  if (data === 'reporters') return topReporters()
  if (data === 'server') return sectionServer()
  if (data === 'logs') return sectionLogs()
  if (data === 'restart') return doRestart()
  if (data === 'resync') return doResync()
  if (data === 'retag') return doRetag()
  if (data === 'backup') return doBackupNow()
  if (data === 'backups') return sectionBackups()
  if (data.startsWith('bk:')) return sendBackupByIndex(Number(data.split(':')[1]))
  if (data === 'nick') {
    state = { mode: 'nick' }
    return tgEdit(msgId, 'пришли ник юзера')
  }
  if (data === 'pinsearch') {
    state = { mode: 'pinsearch' }
    return tgEdit(msgId, 'пришли id пина или слово из названия/описания')
  }

  const [kind, key, action] = data.split(':')

  if (kind === 'pin' && action) {
    if (action === 'view') return sendPinCard(key)
    if (action === 'del') {
      // подтверждение первого клика
      return tgEdit(
        msgId,
        'точно удалить пин? это необратимо (лайки/комменты/жалобы уйдут с ним)',
        kb([
          [{ text: '💣 да, удалить', callback_data: `pin:${key}:del2` }],
          [{ text: 'отмена', callback_data: `pin:${key}:view` }],
        ]),
      )
    }
    if (action === 'del2') {
      const pin = await getPin(key)
      if (!pin) return tgEdit(msgId, 'пин уже удалён')
      await prisma.pin.delete({ where: { id: key } })
      return tgEdit(msgId, `🗑 пин «${pin.title ?? key}» удалён`, MAIN_MENU)
    }
    if (action === 'unhide') {
      const pin = await getPin(key)
      if (!pin) return
      if (pin.reportsCount >= 5) {
        // скрыт жалобами — вернуть = обнулить
        await prisma.pin.update({ where: { id: key }, data: { reportsCount: 0 } })
        await prisma.report.deleteMany({ where: { pinId: key } })
        return tgEdit(msgId, '↩ жалобы обнулены, пин снова в ленте', MAIN_MENU)
      }
      // видимый — ручное скрытие админом
      await prisma.pin.update({ where: { id: key }, data: { reportsCount: 5 } })
      return tgEdit(msgId, '🙈 пин скрыт из лент (жалоб не добавлено)', MAIN_MENU)
    }
    if (action === 'sens') {
      const pin = await getPin(key)
      if (!pin) return
      await prisma.pin.update({ where: { id: key }, data: { isSensitive: !pin.isSensitive } })
      return tgEdit(msgId, `sensitive: ${!pin.isSensitive ? 'включён' : 'снят'}`, MAIN_MENU)
    }
    if (action === 'title') {
      state = { mode: 'title', arg: key }
      return tgEdit(msgId, 'пришли новое название пина (до 80 символов)')
    }
    if (action === 'ban') {
      const pin = await getPin(key)
      if (!pin) return
      await prisma.user.update({ where: { id: pin.authorId }, data: { banned: true } })
      return tgEdit(msgId, `🚫 @${pin.author.username} забанен`, MAIN_MENU)
    }
    if (action === 'comments') return pinComments(key, msgId)
  }

  if (kind === 'u' && action) {
    if (action === 'card') return userCard(key, msgId)
    if (action === 'ban') {
      await prisma.user.update({ where: { username: key }, data: { banned: true } })
      return tgEdit(msgId, `🚫 @${key} забанен`, MAIN_MENU)
    }
    if (action === 'unban') {
      await prisma.user.update({ where: { username: key }, data: { banned: false } })
      return tgEdit(msgId, `✅ @${key} разбанен`, MAIN_MENU)
    }
    if (action === 'del') {
      const count = await prisma.pin.count({ where: { author: { username: key } } })
      return tgEdit(
        msgId,
        `точно удалить @${key} с ${count} пинами? необратимо`,
        kb([
          [{ text: '💣 да, удалить всё', callback_data: `u:${key}:del2` }],
          [{ text: 'отмена', callback_data: `u:${key}:card` }],
        ]),
      )
    }
    if (action === 'del2') {
      const u = await prisma.user.findUnique({ where: { username: key } })
      if (!u) return tgEdit(msgId, 'уже удалён', MAIN_MENU)
      await prisma.user.delete({ where: { id: u.id } })
      return tgEdit(msgId, `💣 @${key} удалён вместе со всем`, MAIN_MENU)
    }
    if (action === 'pins') return userPins(key)
    if (action === 'sensall') {
      const r = await prisma.pin.updateMany({
        where: { author: { username: key }, isSensitive: false },
        data: { isSensitive: true },
      })
      return tgEdit(msgId, `🔒 sensitive включён на ${r.count} пинах @${key}`, MAIN_MENU)
    }
  }
}

async function routeMessage(text: string) {
  if (state.mode === 'nick') {
    state = { mode: 'idle' }
    return userCard(text.trim().replace(/^@/, '').toLowerCase())
  }
  if (state.mode === 'pinsearch') {
    state = { mode: 'idle' }
    return sectionPinSearch(text.trim())
  }
  if (state.mode === 'title' && state.arg) {
    const pinId = state.arg
    state = { mode: 'idle' }
    const title = text.trim().slice(0, 80)
    if (!title) return sendText('пустое название, отмена')
    await prisma.pin.update({ where: { id: pinId }, data: { title } })
    return sendPinCard(pinId, '✏ название обновлено')
  }

  // удаление коммента: /cm_xxxxxxxx
  if (text.startsWith('/cm_')) {
    const prefix = text.slice(4)
    const comment = await prisma.comment.findFirst({ where: { id: { startsWith: prefix } } })
    if (!comment) return sendText('коммент не найден')
    await prisma.comment.delete({ where: { id: comment.id } })
    return sendText('💣 коммент удалён')
  }

  if (text === '/start' || text === '/menu') {
    state = { mode: 'idle' }
    return sendText('админка nsfwterest', MAIN_MENU)
  }
  if (text === '/stats') return sectionStats()
  if (text === '/week') return sectionWeek()
  if (text === '/reports') return pageReports(0)
  if (text === '/hidden') return pageHidden(0)
  if (text === '/fresh') return pageFresh(0)
  if (text === '/users') return pageUsers(0)
  if (text === '/tags') return sectionTags()
  if (text === '/server') return sectionServer()
  if (text === '/backup') return doBackupNow()
  if (text === '/reporters') return topReporters()
  return sendText('не понял. /menu — главное меню', MAIN_MENU)
}

// ---------- алерты жалоб ----------

let lastSeenReport = new Date()

async function alertLoop() {
  const reports = await prisma.report.findMany({
    where: { createdAt: { gt: lastSeenReport } },
    orderBy: { createdAt: 'asc' },
    take: 10,
    include: {
      user: { select: { username: true } },
      pin: { select: { id: true, title: true, reportsCount: true, author: { select: { username: true } } } },
    },
  })
  if (!reports.length) return
  lastSeenReport = reports[reports.length - 1].createdAt
  for (const r of reports) {
    if (!r.pin) continue
    const hidden = r.pin.reportsCount >= 5 ? ' — ПИН АВТОСКРЫТ' : ''
    await sendText(
      [
        `🚨 жалоба от @${r.user.username}`,
        `пин «${r.pin.title ?? '(без названия)'}» от @${r.pin.author.username}`,
        `жалоб теперь: ${r.pin.reportsCount}/5${hidden}`,
      ].join('\n'),
      kb([
        [
          { text: '👀 карточка', callback_data: `pin:${r.pin.id}:view` },
          { text: '🗑 удалить', callback_data: `pin:${r.pin.id}:del` },
        ],
        [{ text: '↩ вернуть в ленту', callback_data: `pin:${r.pin.id}:unhide` }],
      ]),
    )
  }
}

// ---------- автобэкап ----------

async function autoBackupLoop() {
  const today = new Date().toISOString().slice(0, 10)
  const files = listBackups()
  const haveToday = files.some((f) => f.includes(today.replace(/-/g, '-').slice(0, 10)))
  if (!haveToday) {
    const file = makeBackupFile()
    if (file) {
      await sendText(`💾 авто-бэкап на день сделан: ${path.basename(file)} (${Math.round(statSync(file).size / 1024)} кб)`)
    }
  }
}

// ---------- дворник: пустые аккаунты старше 12ч ----------

async function janitorLoop() {
  const cutoff = new Date(Date.now() - 12 * 3_600_000)
  const gone = await prisma.user.deleteMany({
    where: {
      createdAt: { lt: cutoff },
      AND: [
        { pins: { none: {} } },
        { likes: { none: {} } },
        { comments: { none: {} } },
        { boards: { none: {} } },
        { following: { none: {} } },
        { followers: { none: {} } },
        { notifications: { none: {} } },
      ],
    },
  })
  if (gone.count > 0) {
    console.log(`дворник: удалено пустых аккаунтов — ${gone.count}`)
    await sendText(`🧹 дворник: вымел ${gone.count} пустых аккаунтов (без действий, старше 12ч)`)
  }
}

// ---------- поллинг ----------

let offset = 0

async function main() {
  console.log('админ-бот запущен, поллинг...')
  await tg('setMyCommands', {
    commands: [
      { command: 'menu', description: 'главное меню' },
      { command: 'stats', description: 'статистика' },
      { command: 'week', description: 'последние 7 дней' },
      { command: 'reports', description: 'очередь жалоб' },
      { command: 'hidden', description: 'скрытые пины' },
      { command: 'fresh', description: 'свежие пины' },
      { command: 'users', description: 'список юзеров' },
      { command: 'tags', description: 'топ тегов' },
      { command: 'server', description: 'состояние сервера' },
      { command: 'backup', description: 'бэкап базы сейчас' },
      { command: 'reporters', description: 'топ жалобщиков' },
    ],
  })
  await sendText('админка nsfwterest онлайн — обновился, кнопок больше', MAIN_MENU)
  setInterval(() => alertLoop().catch(() => {}), 60_000)
  setInterval(() => autoBackupLoop().catch(() => {}), 6 * 3_600_000)
  setInterval(() => janitorLoop().catch(() => {}), 3_600_000)

  for (;;) {
    try {
      const res = await fetch(`https://api.telegram.org/bot${TOKEN}/getUpdates?timeout=30&offset=${offset}`, {
        signal: AbortSignal.timeout(40_000),
      })
      const data = (await res.json()) as {
        ok: boolean
        result?: {
          update_id: number
          message?: { chat: { id: number }; text?: string }
          callback_query?: { id: string; data: string; message: { message_id: number; chat: { id: number } } }
        }[]
      }
      if (!data.ok || !data.result) {
        await new Promise((r) => setTimeout(r, 3000))
        continue
      }
      for (const upd of data.result) {
        offset = upd.update_id + 1
        if (upd.callback_query) {
          if (String(upd.callback_query.message.chat.id) !== ADMIN_CHAT) continue
          // снимаем «часики» с кнопки сразу
          tg('answerCallbackQuery', { callback_query_id: upd.callback_query.id }).catch(() => {})
          await routeCallback(upd.callback_query.data, upd.callback_query.message.message_id)
        }
        if (upd.message?.text) {
          if (String(upd.message.chat.id) !== ADMIN_CHAT) continue
          await routeMessage(upd.message.text)
        }
      }
    } catch {
      await new Promise((r) => setTimeout(r, 3000))
    }
  }
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
