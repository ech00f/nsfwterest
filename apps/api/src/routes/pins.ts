import type { FastifyPluginAsync, FastifyRequest } from 'fastify'
import path from 'node:path'
import { mkdir, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import sharp from 'sharp'
import { prisma } from '../db'
import { agedGuard } from '../guards'
import { slugify } from '../slug'
import { tagImage } from '../tagger'
import { rateLimit } from '../ratelimit'
import { notify } from '../notify'

const STORAGE_ROOT = path.resolve(process.cwd(), 'storage')
const MEDIA_PREFIX = '/media'
const PIN_DIR = path.join(STORAGE_ROOT, 'pins')
const THUMB_DIR = path.join(STORAGE_ROOT, 'thumbs')
const THUMB_WIDTH = 640

const ALLOWED = new Map<string, { ext: string; kind: 'IMAGE' | 'GIF' }>([
  ['image/jpeg', { ext: 'jpg', kind: 'IMAGE' }],
  ['image/png', { ext: 'png', kind: 'IMAGE' }],
  ['image/webp', { ext: 'webp', kind: 'IMAGE' }],
  ['image/gif', { ext: 'gif', kind: 'GIF' }],
])

function parseCursor(cursor: string | undefined): { at: Date; id: string } | null {
  if (!cursor) return null
  const sep = cursor.lastIndexOf('~')
  if (sep < 0) return null
  const at = new Date(cursor.slice(0, sep))
  const id = cursor.slice(sep + 1)
  return Number.isNaN(at.getTime()) || !id ? null : { at, id }
}

export function encodeCursor(createdAt: Date, id: string): string {
  return `${createdAt.toISOString()}~${id}`
}

// условие «строго после курсора» с тай-брейком по id
export function afterCursor(c: { at: Date; id: string }) {
  return {
    OR: [{ createdAt: { lt: c.at } }, { AND: [{ createdAt: { equals: c.at } }, { id: { lt: c.id } }] }],
  }
}

export function shapePin(p: {
  id: string
  title: string | null
  thumbPath: string
  width: number
  height: number
  kind: string
  isSensitive: boolean
  createdAt: Date
  author: { id: string; username: string }
  mediaPath?: string
  _count?: { likes: number }
  repinOf?: { id: string; author: { username: string } } | null
  tags?: { tag: { slug: string; label: string } }[]
}) {
  return {
    id: p.id,
    title: p.title,
    thumbPath: p.thumbPath,
    width: p.width,
    height: p.height,
    kind: p.kind,
    isSensitive: p.isSensitive,
    createdAt: p.createdAt.toISOString(),
    author: p.author,
    likes: p._count?.likes ?? 0,
    repinOf: p.repinOf ?? null,
    tags: (p.tags ?? []).map((t) => t.tag),
  }
}

export const PIN_INCLUDE = {
  author: { select: { id: true, username: true } },
  _count: { select: { likes: true } },
  repinOf: { select: { id: true, author: { select: { username: true } } } },
  tags: { select: { tag: { select: { slug: true, label: true } } } },
}

export const PAGE = 30
// пин с таким числом жалоб исчезает из лент и поиска (деталька остаётся доступной)
export const HIDE_THRESHOLD = 5

export const pinRoutes: FastifyPluginAsync = async (app) => {
  await mkdir(PIN_DIR, { recursive: true })
  await mkdir(THUMB_DIR, { recursive: true })

  app.get('/feed', { preHandler: [app.authenticate] }, async (req) => {
    const tab = (req.query as { tab?: string }).tab ?? 'fresh'
    const cursorRaw = (req.query as { cursor?: string }).cursor

    if (tab === 'popular') {
      // популярное: сортировка по лайкам, для MVP пагинация смещением
      const offset = Math.max(0, Number(cursorRaw ?? 0) || 0)
      // prisma создаёт колонки в camelCase и берёт их в кавычки — в raw SQL только так
      const rows = await prisma.$queryRaw<
        {
          id: string
          title: string | null
          thumbPath: string
          width: number
          height: number
          kind: string
          isSensitive: boolean
          createdAt: Date
          author_id: string
          username: string
          likes: bigint
        }[]
      >`
        SELECT p."id", p."title", p."thumbPath", p."width", p."height", p."kind", p."isSensitive",
               p."createdAt", u."id" AS author_id, u."username",
               COUNT(l."userId")::bigint AS likes
        FROM "Pin" p
        JOIN "User" u ON u."id" = p."authorId"
        LEFT JOIN "Like" l ON l."pinId" = p."id"
        GROUP BY p."id", u."id"
        ORDER BY likes DESC, p."createdAt" DESC, p."id" DESC
        LIMIT ${PAGE + 1} OFFSET ${offset}
      `
      const hasMore = rows.length > PAGE
      const pins = rows.slice(0, PAGE).map((r) =>
        shapePin({
          id: r.id,
          title: r.title,
          thumbPath: r.thumbPath,
          width: r.width,
          height: r.height,
          kind: r.kind,
          isSensitive: r.isSensitive,
          createdAt: r.createdAt,
          author: { id: r.author_id, username: r.username },
          _count: { likes: Number(r.likes) },
        }),
      )
      return { pins, nextCursor: hasMore ? String(offset + PAGE) : null }
    }

    const cursor = parseCursor(cursorRaw)
    const baseWhere = {
      reportsCount: { lt: HIDE_THRESHOLD },
      ...(tab === 'following'
        ? { author: { followers: { some: { followerId: req.user.sub } } } }
        : {}),
      ...(cursor ? afterCursor(cursor) : {}),
    }

    const rows = await prisma.pin.findMany({
      where: baseWhere,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: PAGE + 1,
      include: PIN_INCLUDE,
    })
    const hasMore = rows.length > PAGE
    const pins = rows.slice(0, PAGE).map(shapePin)
    return {
      pins,
      nextCursor: hasMore ? encodeCursor(rows[PAGE - 1].createdAt, rows[PAGE - 1].id) : null,
    }
  })


// ---------- создание пина из буфера: общий путь загрузки и импорта ----------

type PinMeta = { title: string; description: string }

async function createPinFromBuffer(
  buffer: Buffer,
  mimetype: string,
  authorId: string,
  meta: PinMeta,
  log: FastifyRequest['log'],
) {
  const allowed = ALLOWED.get(mimetype)
  if (!allowed) return { code: 415 as const, error: 'unsupported_type' }
  let m: sharp.Metadata
  try {
    m = await sharp(buffer, { animated: false }).metadata()
  } catch {
    return { code: 400 as const, error: 'bad_image' }
  }
  if (!m.width || !m.height) return { code: 400 as const, error: 'bad_image' }

  const id = randomUUID()
  const mediaPath = `${MEDIA_PREFIX}/pins/${id}.${allowed.ext}`
  const thumbPath = `${MEDIA_PREFIX}/thumbs/${id}.webp`
  await writeFile(path.join(PIN_DIR, `${id}.${allowed.ext}`), buffer)
  await sharp(buffer, { animated: false })
    .resize({ width: THUMB_WIDTH, withoutEnlargement: true })
    .webp({ quality: 80 })
    .toFile(path.join(THUMB_DIR, `${id}.webp`))

  let tags: { slug: string; label: string }[] = []
  let isSensitive = true // ошибка модели = fail-safe: считаем взрослым
  try {
    const t0 = await tagImage(buffer)
    tags = t0.tags
    isSensitive = t0.sensitive
    log.info({ rating: t0.rating, tagCount: t0.tags.length }, 'auto-tagged')
  } catch (e) {
    log.warn({ err: (e as Error).message }, 'tagger failed')
  }

  const pin = await prisma.pin.create({
    data: {
      id,
      authorId,
      mediaPath,
      thumbPath,
      width: m.width,
      height: m.height,
      kind: allowed.kind,
      title: meta.title.trim().slice(0, 140) || null,
      description: meta.description.trim().slice(0, 500) || null,
      isSensitive,
      tags: {
        create: tags.map((t) => ({
          tag: {
            connectOrCreate: { where: { slug: t.slug }, create: { slug: t.slug, label: t.label } },
          },
        })),
      },
    },
    include: {
      author: { select: { id: true, username: true } },
      _count: { select: { likes: true } },
      tags: { include: { tag: true } },
    },
  })
  return { code: 201 as const, pin: shapePin(pin) }
}

  app.post('/pins', { preHandler: [app.authenticate, agedGuard] }, async (req, reply) => {
    if (!rateLimit(`upload:${req.user.sub}`, 30, 3_600_000))
      return reply.code(429).send({ error: 'rate_limited' })

    // читаем весь multipart-поток: file.fields содержит только поля ДО файла,
    // а браузер стримит большие картинки — поля после файла терялись.
    let fileBuf: Buffer | null = null
    let mimetype = ''
    const fields: Record<string, string> = {}
    for await (const part of req.parts({ limits: { fileSize: 30 * 1024 * 1024 } })) {
      if ('value' in part) {
        fields[part.fieldname] = String(part.value)
      } else if (fileBuf === null && part.fieldname === 'media') {
        fileBuf = (await part.toBuffer()) as Buffer
        mimetype = part.mimetype
      }
    }
    if (!fileBuf) return reply.code(400).send({ error: 'no_file' })

    const result = await createPinFromBuffer(
      fileBuf,
      mimetype,
      req.user.sub,
      { title: fields.title ?? '', description: fields.description ?? '' },
      req.log,
    )
    if ('error' in result) return reply.code(result.code).send({ error: result.error })
    return reply.code(201).send({ pin: result.pin })
  })

  // ---------- импорт по ссылке ----------

  const IMPORT_MAX = 10 * 1024 * 1024

  function isPrivateIp(ip: string): boolean {
    if (ip.includes(':')) {
      const low = ip.toLowerCase()
      return (
        low === '::1' ||
        low === '::' ||
        low.startsWith('fe80') ||
        low.startsWith('fc') ||
        low.startsWith('fd')
      )
    }
    const o = ip.split('.').map(Number)
    return (
      o[0] === 0 ||
      o[0] === 10 ||
      o[0] === 127 ||
      (o[0] === 100 && o[1] >= 64 && o[1] <= 127) ||
      (o[0] === 169 && o[1] === 254) ||
      (o[0] === 172 && o[1] >= 16 && o[1] <= 31) ||
      (o[0] === 192 && o[1] === 168)
    )
  }

  async function assertPublicHost(url: URL): Promise<boolean> {
    try {
      const addrs = await lookup(url.hostname, { all: true })
      if (addrs.length === 0) return false
      return addrs.every((a) => !isPrivateIp(a.address))
    } catch {
      return false
    }
  }

  // качает картинку по url, обходя редиректы вручную: каждый прыжок обязан
  // вести на публичный хост — иначе import превратился бы в ssrf-ручку
  async function fetchImageGuarded(rawUrl: string): Promise<{ buffer: Buffer; type: string } | { error: string }> {
    let current = rawUrl
    for (let hop = 0; hop < 3; hop++) {
      let u: URL
      try {
        u = new URL(current)
      } catch {
        return { error: 'bad_url' }
      }
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return { error: 'bad_url' }
      // reddit.com/media?url=<прямая ссылка> — распаковать параметр
      if ((u.hostname === 'reddit.com' || u.hostname === 'www.reddit.com') && u.pathname === '/media' && u.searchParams.get('url')) {
        current = u.searchParams.get('url')!
        continue
      }
      if (!(await assertPublicHost(u))) return { error: 'bad_url' }

      const res = await fetch(u, {
        redirect: 'manual',
        signal: AbortSignal.timeout(10_000),
        headers: {
          'user-agent': 'nsfwterest-import/1.0 (+https://nsfwterest.xyz)',
          accept: 'image/*',
        },
      })
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        current = new URL(res.headers.get('location')!, u).toString()
        continue
      }
      if (!res.ok) return { error: 'fetch_failed' }
      const len = Number(res.headers.get('content-length') ?? 0)
      if (len > IMPORT_MAX) return { error: 'too_large' }
      const type = (res.headers.get('content-type') ?? '').split(';')[0].trim()
      if (ALLOWED.has(type)) {
        const buf = Buffer.from(await res.arrayBuffer())
        if (buf.length > IMPORT_MAX) return { error: 'too_large' }
        return { buffer: buf, type }
      }
      // страница вместо картинки: reddit /media, imgur без расширения, посты.
      // вытаскиваем og:image и качаем уже её — один уровень вложенности.
      if (!/html|xml/.test(type)) return { error: 'unsupported_type' }
      if (len > 1024 * 1024 || (len === 0 && hop === 2)) return { error: 'unsupported_type' }
      const html = (await res.text()).slice(0, 1024 * 1024)
      const og = html.match(/<meta[^>]+property=["']og:image(?::secure_url)?["'][^>]*>/i)
        ?? html.match(/<meta[^>]+name=["']twitter:image(?::src)?["'][^>]*>/i)
      if (!og) return { error: 'unsupported_type' }
      const src = og[0].match(/content=["']([^"']+)["']/i)?.[1]
      if (!src) return { error: 'unsupported_type' }
      const ogUrl = new URL(src, u).toString()
      if (ogUrl === rawUrl || ogUrl === current) return { error: 'unsupported_type' }
      current = ogUrl
      continue
    }
    return { error: 'too_many_redirects' }
  }

  app.post('/pins/import', { preHandler: [app.authenticate, agedGuard] }, async (req, reply) => {
    if (!rateLimit(`import:${req.user.sub}`, 15, 3_600_000))
      return reply.code(429).send({ error: 'rate_limited' })

    const body = (req.body ?? {}) as { url?: unknown; title?: unknown; description?: unknown }
    const rawUrl = typeof body.url === 'string' ? body.url.trim() : ''
    if (!rawUrl || rawUrl.length > 2000) return reply.code(400).send({ error: 'bad_url' })

    const fetched = await fetchImageGuarded(rawUrl)
    if ('error' in fetched) return reply.code(400).send({ error: fetched.error })

    const result = await createPinFromBuffer(
      fetched.buffer,
      fetched.type,
      req.user.sub,
      {
        title: typeof body.title === 'string' ? body.title : '',
        description: typeof body.description === 'string' ? body.description : '',
      },
      req.log,
    )
    if ('error' in result) return reply.code(result.code).send({ error: result.error })
    req.log.info({ host: new URL(rawUrl).hostname }, 'pin imported')
    return reply.code(201).send({ pin: result.pin })
  })

  app.get('/pins/:id', { preHandler: [app.authenticate] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const pin = await prisma.pin.findUnique({
      where: { id },
      include: {
        ...PIN_INCLUDE,
        tags: { include: { tag: true } },
      },
    })
    if (!pin) return reply.code(404).send({ error: 'not_found' })
    const [likedByMe, savedByMe] = await Promise.all([
      prisma.like.findUnique({
        where: { userId_pinId: { userId: req.user.sub, pinId: id } },
      }),
      prisma.save.findUnique({
        where: { userId_pinId: { userId: req.user.sub, pinId: id } },
      }),
    ])
    return {
      pin: {
        ...shapePin(pin),
        mediaPath: pin.mediaPath,
        description: pin.description,
        likedByMe: !!likedByMe,
        savedByMe: !!savedByMe,
        tags: pin.tags.map((t) => ({ slug: t.tag.slug, label: t.tag.label })),
      },
    }
  })

  // ---------- лайки ----------

  app.post('/pins/:id/like', { preHandler: [app.authenticate, agedGuard] }, async (req, reply) => {
    if (!rateLimit(`like:${req.user.sub}`, 120, 60_000))
      return reply.code(429).send({ error: 'rate_limited' })
    const { id } = req.params as { id: string }
    const pin = await prisma.pin.findUnique({ where: { id } })
    if (!pin) return reply.code(404).send({ error: 'not_found' })
    const created = await prisma.like.findUnique({
      where: { userId_pinId: { userId: req.user.sub, pinId: id } },
    })
    if (!created) await notify(pin.authorId, req.user.sub, 'like', id)
    await prisma.like.upsert({
      where: { userId_pinId: { userId: req.user.sub, pinId: id } },
      create: { userId: req.user.sub, pinId: id },
      update: {},
    })
    return { likes: await prisma.like.count({ where: { pinId: id } }), likedByMe: true }
  })

  app.delete('/pins/:id/like', { preHandler: [app.authenticate] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    await prisma.like.deleteMany({ where: { userId: req.user.sub, pinId: id } })
    return { likes: await prisma.like.count({ where: { pinId: id } }), likedByMe: false }
  })

  // ---------- сохранения ----------

  app.post('/pins/:id/save', { preHandler: [app.authenticate, agedGuard] }, async (req, reply) => {
    if (!rateLimit(`save:${req.user.sub}`, 120, 60_000))
      return reply.code(429).send({ error: 'rate_limited' })
    const { id } = req.params as { id: string }
    const pin = await prisma.pin.findUnique({ where: { id } })
    if (!pin) return reply.code(404).send({ error: 'not_found' })
    await prisma.save.upsert({
      where: { userId_pinId: { userId: req.user.sub, pinId: id } },
      create: { userId: req.user.sub, pinId: id },
      update: {},
    })
    return { savedByMe: true }
  })

  app.delete('/pins/:id/save', { preHandler: [app.authenticate] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    await prisma.save.deleteMany({ where: { userId: req.user.sub, pinId: id } })
    return { savedByMe: false }
  })

  // ---------- репины ----------

  app.post('/pins/:id/repin', { preHandler: [app.authenticate, agedGuard] }, async (req, reply) => {
    if (!rateLimit(`repin:${req.user.sub}`, 20, 3_600_000))
      return reply.code(429).send({ error: 'rate_limited' })
    const { id } = req.params as { id: string }
    const original = await prisma.pin.findUnique({ where: { id } })
    if (!original) return reply.code(404).send({ error: 'not_found' })
    if (original.authorId === req.user.sub)
      return reply.code(400).send({ error: 'own_pin' })
    // один репин пина на пользователя: проверка + уникальный индекс в базе как страховка
    const duplicate = await prisma.pin.findFirst({
      where: { authorId: req.user.sub, repinOfId: id },
    })
    if (duplicate) return reply.code(409).send({ error: 'already_repin' })

    const repin = await prisma.pin.create({
      data: {
        authorId: req.user.sub,
        mediaPath: original.mediaPath,
        thumbPath: original.thumbPath,
        width: original.width,
        height: original.height,
        kind: original.kind,
        title: original.title,
        isSensitive: original.isSensitive,
        repinOfId: original.id,
        tags: {
          create: (
            await prisma.pinTag.findMany({ where: { pinId: original.id } })
          ).map((t) => ({
            tag: { connect: { id: t.tagId } },
          })),
        },
      },
      include: PIN_INCLUDE,
    }).catch((e) => {
      // гонка двух параллельных репинов ловится уникальным индексом
      if ((e as { code?: string }).code === 'P2002')
        throw Object.assign(new Error('already_repin'), { statusCode: 409 })
      throw e
    })
    if (!repin) return reply.code(500).send({ error: 'error' })
    await notify(original.authorId, req.user.sub, 'repin', original.id)
    return reply.code(201).send({ pin: shapePin(repin) })
  })

  // ---------- комменты ----------

  app.get('/pins/:id/comments', { preHandler: [app.authenticate] }, async (req) => {
    const { id } = req.params as { id: string }
    const comments = await prisma.comment.findMany({
      where: { pinId: id },
      orderBy: { createdAt: 'asc' },
      take: 100,
      include: { user: { select: { username: true } } },
    })
    return {
      comments: comments.map((c) => ({
        id: c.id,
        parentId: c.parentId,
        body: c.body,
        createdAt: c.createdAt.toISOString(),
        username: c.user.username,
      })),
    }
  })

  app.post('/pins/:id/report', { preHandler: [app.authenticate, agedGuard] }, async (req, reply) => {
    if (!rateLimit(`report:${req.user.sub}`, 10, 3_600_000))
      return reply.code(429).send({ error: 'rate_limited' })
    const { id } = req.params as { id: string }
    const body = (req.body ?? {}) as { reason?: string }
    const reason = (body.reason ?? '').trim().slice(0, 200)

    const pin = await prisma.pin.findUnique({ where: { id } })
    if (!pin) return reply.code(404).send({ error: 'not_found' })
    if (pin.authorId === req.user.sub) return reply.code(400).send({ error: 'cant_report_own' })

    try {
      await prisma.report.create({ data: { pinId: id, userId: req.user.sub, reason } })
    } catch (e) {
      if ((e as { code?: string }).code === 'P2002')
        return reply.code(409).send({ error: 'already_reported' })
      throw e
    }
    // 5 жалоб от разных пользователей — пин уходит из лент и поиска
    await prisma.pin.update({ where: { id }, data: { reportsCount: { increment: 1 } } })
    const reports = await prisma.pin.findUnique({ where: { id }, select: { reportsCount: true } })
    return reply.code(201).send({ reported: true, reportsCount: reports?.reportsCount ?? 1 })
  })

  app.post('/pins/:id/comments', { preHandler: [app.authenticate, agedGuard] }, async (req, reply) => {
    if (!rateLimit(`comment:${req.user.sub}`, 30, 600_000))
      return reply.code(429).send({ error: 'rate_limited' })
    const { id } = req.params as { id: string }
    const payload = (req.body ?? {}) as { body?: unknown; parentId?: unknown }
    const bodyRaw = typeof payload.body === 'string' ? payload.body : ''
    const body = bodyRaw.trim().slice(0, 500)
    if (!body) return reply.code(400).send({ error: 'bad_request' })
    const pin = await prisma.pin.findUnique({ where: { id } })
    if (!pin) return reply.code(404).send({ error: 'not_found' })

    // ответ: родитель обязан быть комментом этого же пина
    let parentId: string | null = null
    if (typeof payload.parentId === 'string' && payload.parentId) {
      const parent = await prisma.comment.findUnique({ where: { id: payload.parentId } })
      if (!parent || parent.pinId !== id) return reply.code(400).send({ error: 'bad_parent' })
      parentId = parent.id
    }

    const c = await prisma.comment.create({
      data: { pinId: id, userId: req.user.sub, body, parentId },
      include: { user: { select: { username: true } } },
    })
    if (!parentId) await notify(pin.authorId, req.user.sub, 'comment', id)
    // ответ: уведомление автору родительского коммента (если не сам себе)
    if (parentId) {
      const parent = await prisma.comment.findUnique({ where: { id: parentId }, select: { userId: true } })
      if (parent && parent.userId !== req.user.sub) await notify(parent.userId, req.user.sub, 'reply', id)
    }
    return reply
      .code(201)
      .send({ comment: { id: c.id, parentId: c.parentId, body: c.body, createdAt: c.createdAt.toISOString(), username: c.user.username } })
  })

  // ---------- похожие пины: общие теги ----------

  app.get('/pins/:id/similar', { preHandler: [app.authenticate] }, async (req) => {
    const { id } = req.params as { id: string }
    const rows = await prisma.$queryRaw<
      {
        id: string
        title: string | null
        thumbPath: string
        width: number
        height: number
        kind: string
        isSensitive: boolean
        createdAt: Date
        author_id: string
        username: string
        likes: bigint
      }[]
    >`
      SELECT p."id", p."title", p."thumbPath", p."width", p."height", p."kind", p."isSensitive",
             p."createdAt", u."id" AS author_id, u."username",
             COUNT(DISTINCT pt2."tagId")::bigint AS shared,
             COUNT(DISTINCT l."userId")::bigint AS likes
      FROM "PinTag" pt1
      JOIN "PinTag" pt2 ON pt2."tagId" = pt1."tagId" AND pt2."pinId" <> pt1."pinId"
      JOIN "Pin" p ON p."id" = pt2."pinId"
      JOIN "User" u ON u."id" = p."authorId"
      LEFT JOIN "Like" l ON l."pinId" = p."id"
      WHERE pt1."pinId" = ${id} AND p."reportsCount" < 5
      GROUP BY p."id", u."id"
      ORDER BY shared DESC, likes DESC, p."createdAt" DESC
      LIMIT 12
    `
    return {
      pins: rows.map((r) =>
        shapePin({
          id: r.id,
          title: r.title,
          thumbPath: r.thumbPath,
          width: r.width,
          height: r.height,
          kind: r.kind,
          isSensitive: r.isSensitive,
          createdAt: r.createdAt,
          author: { id: r.author_id, username: r.username },
          _count: { likes: Number(r.likes) },
        }),
      ),
    }
  })

  // ---------- популярные теги ----------

  app.get('/tags/popular', { preHandler: [app.authenticate] }, async () => {
    const rows = await prisma.$queryRaw<{ slug: string; label: string; cnt: bigint }[]>`
      SELECT t."slug", t."label", COUNT(*)::bigint AS cnt
      FROM "Tag" t
      JOIN "PinTag" pt ON pt."tagId" = t."id"
      JOIN "Pin" p ON p."id" = pt."pinId" AND p."reportsCount" < 5
      GROUP BY t."id"
      ORDER BY cnt DESC, t."slug" ASC
      LIMIT 24
    `
    return { tags: rows.map((r) => ({ slug: r.slug, label: r.label, count: Number(r.cnt) })) }
  })
}

// MediaType для multipart в fastify типизирован свободно, поэтому тут any в паре мест — осознанно
export type _ = FastifyRequest
