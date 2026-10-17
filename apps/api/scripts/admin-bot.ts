// админ-бот nsfwterest: модерация, статы, баны, бэкапы, сервер.
// запуск: pnpm --filter api exec tsx scripts/admin-bot.ts
// env: TELEGRAM_BOT_TOKEN, ADMIN_CHAT_ID, API_URL (опционально)
import { execSync, execFileSync } from 'node:child_process'
import { readFileSync, existsSync, statSync, unlinkSync } from 'node:fs'
import path from 'node:path'
import { prisma } from '../src/db'

const TOKEN = process.env.TELEGRAM_BOT_TOKEN ?? ''
const ADMIN_CHAT = process.env.ADMIN_CHAT_ID ?? ''
const API_URL = process.env.API_URL ?? 'http://127.0.0.1:4000'
const STORAGE = path.resolve(process.cwd(), 'storage')

if (!TOKEN || !ADMIN_CHAT) {
  console.error('нужны TELEGRAM_BOT_TOKEN и ADMIN_CHAT_ID в env')
  process.exit(1)
}

// ---------- telegram api ----------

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

async function tgEdit(messageId: number, text: string, keyboard?: Keyboard) {
  await tg('editMessageText', {
    chat_id: ADMIN_CHAT,
    message_id: messageId,
    text,
    ...(keyboard ? { reply_markup: keyboard } : {}),
  })
}

async function sendFileTg(method: 'sendPhoto' | 'sendDocument', file: string, caption: string, extra?: Record<string, unknown>) {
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

function pinKeyboard(p: { id: string; isSensitive: boolean; author: { username: string } }): Keyboard {
  return kb([
    [
      { text: '🗑 удалить', callback_data: `pin:${p.id}:del` },
      { text: '↩ вернуть в ленту', callback_data: `pin:${p.id}:unhide` },
    ],
    [
      { text: p.isSensitive ? '☀ снять sensitive' : '🔒 sensitive', callback_data: `pin:${p.id}:sens` },
      { text: `🚫 бан @${p.author.username}`, callback_data: `pin:${p.id}:ban` },
    ],
    [{ text: '⬅ меню', callback_data: 'menu' }],
  ])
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

// ---------- разделы ----------

const MAIN_MENU: Keyboard = kb([
  [
    { text: '📊 статы', callback_data: 'stats' },
    { text: '🚨 жалобы', callback_data: 'reports' },
  ],
  [
    { text: '🙈 скрытые', callback_data: 'hidden' },
    { text: '👥 юзеры', callback_data: 'users' },
  ],
  [
    { text: '🔎 пин', callback_data: 'pinsearch' },
    { text: '🏷 теги', callback_data: 'tags' },
  ],
  [
    { text: '🖥 сервер', callback_data: 'server' },
    { text: '💾 бэкап', callback_data: 'backup' },
  ],
])

async function sectionStats() {
  const [users, pins, likes, comments, reports, boards, follows, notifs] = await Promise.all([
    prisma.user.count(),
    prisma.pin.count(),
    prisma.like.count(),
    prisma.comment.count(),
    prisma.report.count(),
    prisma.board.count(),
    prisma.follow.count(),
    prisma.notification.count(),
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
      `юзеров: ${users} (+${newUsers} сегодня)`,
      `пинов: ${pins} (+${newPins})`,
      `лайков: ${likes} · комментов: ${comments}`,
      `жалоб всего: ${reports} (+${newReports})`,
      `бордов: ${boards} · подписок: ${follows} · уведомлений: ${notifs}`,
    ].join('\n'),
    MAIN_MENU,
  )
}

async function sectionReports() {
  const pins = await prisma.pin.findMany({
    where: { reportsCount: { gt: 0, lt: 5 } },
    orderBy: { reportsCount: 'desc' },
    take: 3,
  })
  if (!pins.length) return sendText('🚨 очередь жалоб пуста', MAIN_MENU)
  await sendText(`🚨 жалобы в очереди: показываю первые ${pins.length}`, MAIN_MENU)
  for (const p of pins) await sendPinCard(p.id)
}

async function sectionHidden() {
  const pins = await prisma.pin.findMany({
    where: { reportsCount: { gte: 5 } },
    orderBy: { reportsCount: 'desc' },
    take: 3,
  })
  if (!pins.length) return sendText('🙈 скрытых пинов нет', MAIN_MENU)
  await sendText(`🙈 скрытые пины: показываю первые ${pins.length}`, MAIN_MENU)
  for (const p of pins) await sendPinCard(p.id)
}

async function sectionUsers() {
  const users = await prisma.user.findMany({
    orderBy: { createdAt: 'desc' },
    take: 10,
    select: { username: true, banned: true, _count: { select: { pins: true } } },
  })
  const lines = users.map((u) => `${u.banned ? '🚫' : '·'} @${u.username} — ${u._count.pins} пинов`)
  await sendText(['👥 последние юзеры:', ...lines, '', 'пришли ник — карточка юзера'].join('\n'), MAIN_MENU)
}

async function userCard(nick: string) {
  const u = await prisma.user.findUnique({
    where: { username: nick },
    include: { _count: { select: { pins: true, likes: true, comments: true, followers: true, following: true } } },
  })
  if (!u) return sendText(`@${nick} не найден`)
  await sendText(
    [
      `👤 @${u.username}${u.banned ? ' 🚫 ЗАБАНЕН' : ''}`,
      `с нами с ${u.createdAt.toISOString().slice(0, 10)}`,
      `пинов: ${u._count.pins} · лайков: ${u._count.likes} · комментов: ${u._count.comments}`,
      `подписчиков: ${u._count.followers} · подписок: ${u._count.following}`,
      u.bio ? `био: ${u.bio}` : null,
      `id: ${u.id}`,
    ]
      .filter(Boolean)
      .join('\n'),
    kb([
      [
        u.banned
          ? { text: '✅ разбанить', callback_data: `u:${u.username}:unban` }
          : { text: '🚫 забанить', callback_data: `u:${u.username}:ban` },
        { text: '🖼 последние пины', callback_data: `u:${u.username}:pins` },
      ],
      [{ text: '💣 удалить юзера (с пинами)', callback_data: `u:${u.username}:del` }],
      [{ text: '⬅ меню', callback_data: 'menu' }],
    ]),
  )
}

async function userPins(nick: string) {
  const pins = await prisma.pin.findMany({
    where: { author: { username: nick } },
    orderBy: { createdAt: 'desc' },
    take: 3,
    select: { id: true },
  })
  if (!pins.length) return sendText(`у @${nick} нет пинов`)
  await sendText(`пины @${nick}: первые ${pins.length}`)
  for (const p of pins) await sendPinCard(p.id)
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
    take: 3,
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

async function sectionServer() {
  let health = 'мёртв'
  let ready = '—'
  try {
    const h = await fetch(`${API_URL}/health`, { signal: AbortSignal.timeout(4000) })
    health = h.ok ? 'жив' : `болен (${h.status})`
    const r = await fetch(`${API_URL}/readyz`, { signal: AbortSignal.timeout(4000) })
    ready = (await r.json() as { ok?: boolean }).ok ? 'база отвечает' : 'база не отвечает'
  } catch {}
  const up = process.uptime()
  await sendText(
    [
      '🖥 сервер',
      `api: ${health}`,
      `база: ${ready}`,
      `uptime бота: ${Math.floor(up / 86400)}д ${Math.floor(up / 3600) % 24}ч ${Math.floor(up / 60) % 60}м`,
      `node: ${process.version}`,
    ].join('\n'),
    kb([
      [{ text: '🔄 рестарт api', callback_data: 'restart' }],
      [{ text: '🧹 пересчитать жалобы', callback_data: 'resync' }],
      [{ text: '⬅ меню', callback_data: 'menu' }],
    ]),
  )
}

async function doBackup() {
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
  const file = `/tmp/nsfw-backup-${stamp}.sql`
  try {
    execSync(`docker exec nsfwterest-db pg_dump -U nsfwterest nsfwterest > ${file}`, { timeout: 120_000 })
    const size = statSync(file).size
    if (size < 45_000_000) {
      const ok = await sendFileTg('sendDocument', file, `💾 бэкап базы, ${Math.round(size / 1024)} кб`)
      await sendText(ok.ok ? 'бэкап в чате' : 'файл не пролез в тг (лимит 50 мб)')
      unlinkSync(file)
    } else {
      await sendText(`бэкап ${Math.round(size / 1024 / 1024)} мб — лежит на сервере: ${file} (в тг не влезет)`)
    }
  } catch (e) {
    await sendText(`бэкап не удался: ${(e as Error).message.slice(0, 120)}`)
  }
}

async function doRestart() {
  try {
    execFileSync('systemctl', ['restart', 'nsfwterest-api'], { timeout: 30_000 })
    await sendText('🔄 api перезапущен')
  } catch (e) {
    await sendText(`рестарт не удался: ${(e as Error).message.slice(0, 120)}`)
  }
}

async function doResync() {
  const n = await prisma.$executeRaw`
    UPDATE "Pin" p SET "reportsCount" = (SELECT COUNT(*) FROM "Report" r WHERE r."pinId" = p."id")
  `
  await sendText(`🧹 счётчики жалоб пересчитаны (строк затронуто: ${n})`, MAIN_MENU)
}

// ---------- роутинг ----------

let state: 'idle' | 'nick' | 'pinsearch' = 'idle'

async function routeCallback(data: string, msgId: number) {
  if (data === 'menu') {
    state = 'idle'
    return tgEdit(msgId, 'админка nsfwterest', MAIN_MENU)
  }
  if (data === 'stats') return sectionStats()
  if (data === 'reports') return sectionReports()
  if (data === 'hidden') return sectionHidden()
  if (data === 'users') return sectionUsers()
  if (data === 'nick') {
    state = 'nick'
    return tgEdit(msgId, 'пришли ник юзера')
  }
  if (data === 'pinsearch') {
    state = 'pinsearch'
    return tgEdit(msgId, 'пришли id пина или слово из названия/описания')
  }
  if (data === 'tags') return sectionTags()
  if (data === 'server') return sectionServer()
  if (data === 'restart') return doRestart()
  if (data === 'backup') return doBackup()
  if (data === 'resync') return doResync()

  const [kind, key, action] = data.split(':')
  if (kind === 'pin' && action) {
    if (action === 'del') {
      const pin = await getPin(key)
      if (!pin) return tgEdit(msgId, 'пин уже удалён')
      await prisma.pin.delete({ where: { id: key } })
      return tgEdit(msgId, `🗑 пин «${pin.title ?? key}» удалён`)
    }
    if (action === 'unhide') {
      await prisma.pin.update({ where: { id: key }, data: { reportsCount: 0 } })
      await prisma.report.deleteMany({ where: { pinId: key } })
      return tgEdit(msgId, '↩ жалобы обнулены, пин снова в ленте')
    }
    if (action === 'sens') {
      const pin = await getPin(key)
      if (!pin) return
      await prisma.pin.update({ where: { id: key }, data: { isSensitive: !pin.isSensitive } })
      return tgEdit(msgId, `sensitive: ${!pin.isSensitive ? 'включён' : 'снят'}`)
    }
    if (action === 'ban') {
      const pin = await getPin(key)
      if (!pin) return
      await prisma.user.update({ where: { id: pin.authorId }, data: { banned: true } })
      return tgEdit(msgId, `🚫 @${pin.author.username} забанен`)
    }
  }
  if (kind === 'u' && action) {
    if (action === 'ban') {
      await prisma.user.update({ where: { username: key }, data: { banned: true } })
      return tgEdit(msgId, `🚫 @${key} забанен`)
    }
    if (action === 'unban') {
      await prisma.user.update({ where: { username: key }, data: { banned: false } })
      return tgEdit(msgId, `✅ @${key} разбанен`)
    }
    if (action === 'del') {
      const u = await prisma.user.findUnique({ where: { username: key } })
      if (!u) return
      await prisma.user.delete({ where: { id: u.id } })
      return tgEdit(msgId, `💣 @${key} удалён вместе с пинами`)
    }
    if (action === 'pins') return userPins(key)
  }
}

async function routeMessage(text: string) {
  if (state === 'nick') {
    state = 'idle'
    return userCard(text.trim().replace(/^@/, '').toLowerCase())
  }
  if (state === 'pinsearch') {
    state = 'idle'
    return sectionPinSearch(text.trim())
  }
  if (text === '/start' || text === '/menu') {
    state = 'idle'
    return sendText('админка nsfwterest', MAIN_MENU)
  }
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

// ---------- поллинг ----------

let offset = 0

async function main() {
  console.log('админ-бот запущен, поллинг...')
  await sendText('админка nsfwterest онлайн', MAIN_MENU)
  setInterval(() => alertLoop().catch(() => {}), 60_000)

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
          callback_query?: { data: string; message: { message_id: number; chat: { id: number } } }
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
          const d = upd.callback_query.data
          if (d.startsWith('pin:') && d.endsWith(':view')) {
            await sendPinCard(d.split(':')[1])
            continue
          }
          await routeCallback(d, upd.callback_query.message.message_id)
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
