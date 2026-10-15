import type { FastifyPluginAsync, FastifyRequest } from 'fastify'
import path from 'node:path'
import { mkdir, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { prisma } from '../db'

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

function slugify(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^a-zа-яё0-9-]/gi, '')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
}

function parseTags(input: unknown): { slug: string; label: string }[] {
  if (typeof input !== 'string') return []
  const seen = new Set<string>()
  const out: { slug: string; label: string }[] = []
  for (const part of input.split(',')) {
    const label = part.trim().slice(0, 48)
    const slug = slugify(label)
    if (!slug || seen.has(slug)) continue
    seen.add(slug)
    out.push({ slug, label })
    if (out.length >= 12) break
  }
  return out
}

function parseCursor(cursor: string | undefined): { at: Date; id: string } | null {
  if (!cursor) return null
  const sep = cursor.lastIndexOf('~')
  if (sep < 0) return null
  const at = new Date(cursor.slice(0, sep))
  const id = cursor.slice(sep + 1)
  return Number.isNaN(at.getTime()) || !id ? null : { at, id }
}

function encodeCursor(createdAt: Date, id: string): string {
  return `${createdAt.toISOString()}~${id}`
}

// условие «строго после курсора» с тай-брейком по id
function afterCursor(c: { at: Date; id: string }) {
  return {
    OR: [{ createdAt: { lt: c.at } }, { AND: [{ createdAt: { equals: c.at } }, { id: { lt: c.id } }] }],
  }
}

function shapePin(p: {
  id: string
  title: string | null
  thumbPath: string
  width: number
  height: number
  kind: string
  isSensitive: boolean
  createdAt: Date
  author: { id: string; username: string }
  _count?: { likes: number }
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
  }
}

const PAGE = 30

export const pinRoutes: FastifyPluginAsync = async (app) => {
  await mkdir(PIN_DIR, { recursive: true })
  await mkdir(THUMB_DIR, { recursive: true })

  app.get('/feed', { preHandler: [app.authenticate] }, async (req) => {
    const tab = (req.query as { tab?: string }).tab ?? 'fresh'
    const cursorRaw = (req.query as { cursor?: string }).cursor

    if (tab === 'popular') {
      // популярное: сортировка по лайкам, для MVP пагинация смещением
      const offset = Math.max(0, Number(cursorRaw ?? 0) || 0)
      const rows = await prisma.$queryRaw<
        {
          id: string
          title: string | null
          thumb_path: string
          width: number
          height: number
          kind: string
          is_sensitive: boolean
          created_at: Date
          author_id: string
          username: string
          likes: bigint
        }[]
      >`
        SELECT p.id, p.title, p.thumb_path, p.width, p.height, p.kind, p.is_sensitive,
               p.created_at, u.id AS author_id, u.username,
               COUNT(l.user_id)::bigint AS likes
        FROM "Pin" p
        JOIN "User" u ON u.id = p.author_id
        LEFT JOIN "Like" l ON l.pin_id = p.id
        GROUP BY p.id, u.id
        ORDER BY likes DESC, p.created_at DESC, p.id DESC
        LIMIT ${PAGE + 1} OFFSET ${offset}
      `
      const hasMore = rows.length > PAGE
      const pins = rows.slice(0, PAGE).map((r) =>
        shapePin({
          id: r.id,
          title: r.title,
          thumbPath: r.thumb_path,
          width: r.width,
          height: r.height,
          kind: r.kind,
          isSensitive: r.is_sensitive,
          createdAt: r.created_at,
          author: { id: r.author_id, username: r.username },
          _count: { likes: Number(r.likes) },
        }),
      )
      return { pins, nextCursor: hasMore ? String(offset + PAGE) : null }
    }

    const cursor = parseCursor(cursorRaw)
    const baseWhere =
      tab === 'following'
        ? {
            author: { followers: { some: { followerId: req.user.sub } } },
            ...(cursor ? afterCursor(cursor) : {}),
          }
        : cursor
          ? afterCursor(cursor)
          : {}

    const rows = await prisma.pin.findMany({
      where: baseWhere,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: PAGE + 1,
      include: {
        author: { select: { id: true, username: true } },
        _count: { select: { likes: true } },
      },
    })
    const hasMore = rows.length > PAGE
    const pins = rows.slice(0, PAGE).map(shapePin)
    return {
      pins,
      nextCursor: hasMore ? encodeCursor(rows[PAGE - 1].createdAt, rows[PAGE - 1].id) : null,
    }
  })

  app.post('/pins', { preHandler: [app.authenticate] }, async (req, reply) => {
    const file = await req.file({ limits: { fileSize: 30 * 1024 * 1024 } })
    if (!file) return reply.code(400).send({ error: 'no_file' })

    const allowed = ALLOWED.get(file.mimetype)
    if (!allowed) return reply.code(415).send({ error: 'unsupported_type' })

    const fields = file.fields as Record<string, { value?: unknown } | undefined>
    const titleRaw = typeof fields?.title?.value === 'string' ? fields.title.value : ''
    const tags = parseTags(fields?.tags?.value)
    const isSensitive = fields?.isSensitive?.value !== 'false'

    const buffer = await file.toBuffer()
    let meta: sharp.Metadata
    try {
      meta = await sharp(buffer, { animated: false }).metadata()
    } catch {
      return reply.code(400).send({ error: 'bad_image' })
    }
    if (!meta.width || !meta.height) return reply.code(400).send({ error: 'bad_image' })

    const id = randomUUID()
    const mediaPath = `${MEDIA_PREFIX}/pins/${id}.${allowed.ext}`
    const thumbPath = `${MEDIA_PREFIX}/thumbs/${id}.webp`

    await writeFile(path.join(PIN_DIR, `${id}.${allowed.ext}`), buffer)
    await sharp(buffer, { animated: false })
      .resize({ width: THUMB_WIDTH, withoutEnlargement: true })
      .webp({ quality: 80 })
      .toFile(path.join(THUMB_DIR, `${id}.webp`))

    const pin = await prisma.pin.create({
      data: {
        id,
        authorId: req.user.sub,
        mediaPath,
        thumbPath,
        width: meta.width,
        height: meta.height,
        kind: allowed.kind,
        title: titleRaw.trim().slice(0, 140) || null,
        isSensitive,
        tags: {
          create: tags.map((t) => ({
            tag: {
              connectOrCreate: {
                where: { slug: t.slug },
                create: { slug: t.slug, label: t.label },
              },
            },
          })),
        },
      },
      include: {
        author: { select: { id: true, username: true } },
        _count: { select: { likes: true } },
      },
    })

    return reply.code(201).send({ pin: shapePin(pin) })
  })

  app.get('/pins/:id', { preHandler: [app.authenticate] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const pin = await prisma.pin.findUnique({
      where: { id },
      include: {
        author: { select: { id: true, username: true } },
        tags: { include: { tag: true } },
        _count: { select: { likes: true } },
      },
    })
    if (!pin) return reply.code(404).send({ error: 'not_found' })
    return {
      pin: {
        ...shapePin(pin),
        mediaPath: pin.mediaPath,
        description: pin.description,
        tags: pin.tags.map((t) => ({ slug: t.tag.slug, label: t.tag.label })),
      },
    }
  })
}

// MediaType для multipart в fastify типизирован свободно, поэтому тут any в паре мест — осознанно
export type _ = FastifyRequest
