import type { FastifyPluginAsync, FastifyReply } from 'fastify'
import { Prisma } from '@prisma/client'
import { prisma } from '../db'
import { rateLimit } from '../ratelimit'
import { PAGE, shapePin } from './pins'

interface RawPinRow {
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
  taglist: { slug: string; label: string }[] | null
}

function mapRows(rows: RawPinRow[]) {
  return rows.map((r) =>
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
      tags: (r.taglist ?? []).map((t) => ({ tag: t })),
    }),
  )
}

// prisma хранит колонки в camelCase в кавычках — в raw sql только так.
// стеммер 'russian' приводит формы слов к основе: «красного» найдёт «красный».
const SELECT_BODY = Prisma.sql`
  FROM "Pin" p
  JOIN "User" u ON u."id" = p."authorId"
  LEFT JOIN "Like" l ON l."pinId" = p."id"
  LEFT JOIN LATERAL (
    SELECT string_agg(t."slug" || ' ' || t."label", ' ') AS tags,
           jsonb_agg(json_build_object('slug', t."slug", 'label', t."label")) AS taglist
    FROM "PinTag" pt JOIN "Tag" t ON t."id" = pt."tagId"
    WHERE pt."pinId" = p."id"
  ) tt ON true
`

function matchClause(query: string, tagSlug: string) {
  return Prisma.sql`
    (${query} = '' OR to_tsvector('russian',
        coalesce(p."title", '') || ' ' || coalesce(p."description", '') || ' ' || coalesce(tt."tags", '')
      ) @@ websearch_to_tsquery('russian', ${query}))
    AND p."reportsCount" < 5
    AND (${tagSlug} = '' OR EXISTS (
      SELECT 1 FROM "PinTag" pt2 JOIN "Tag" t2 ON t2."id" = pt2."tagId"
      WHERE pt2."pinId" = p."id" AND t2."slug" = ${tagSlug}))
  `
}

export const searchRoutes: FastifyPluginAsync = async (app) => {
  app.get('/search', { preHandler: [app.authenticate] }, async (req, reply: FastifyReply) => {
    if (!rateLimit(`search:${req.user.sub}`, 60, 60_000))
      return reply.code(429).send({ error: 'rate_limited' })

    const params = req.query as { q?: string; tag?: string; sort?: string; cursor?: string }
    const query = (params.q ?? '').trim().slice(0, 100)
    const tagSlug = (params.tag ?? '').trim().toLowerCase().slice(0, 32)
    const sort = params.sort === 'popular' ? 'popular' : 'fresh'
    const cursorRaw = params.cursor ?? ''

    if (!query && !tagSlug) return { pins: [], nextCursor: null }

    if (sort === 'popular') {
      // популярное: смещение, как в ленте
      const offset = Math.max(0, Number(cursorRaw) || 0)
      const rows = await prisma.$queryRaw<RawPinRow[]>(Prisma.sql`
        SELECT p."id", p."title", p."thumbPath", p."width", p."height", p."kind", p."isSensitive",
               p."createdAt", u."id" AS author_id, u."username",
               COUNT(l."userId")::bigint AS likes, tt."taglist"
        ${SELECT_BODY}
        WHERE ${matchClause(query, tagSlug)}
        GROUP BY p."id", u."id", tt."taglist"
        ORDER BY likes DESC, p."createdAt" DESC, p."id" DESC
        LIMIT ${PAGE + 1} OFFSET ${offset}
      `)
      const hasMore = rows.length > PAGE
      return { pins: mapRows(rows.slice(0, PAGE)), nextCursor: hasMore ? String(offset + PAGE) : null }
    }

    // свежее: курсор createdAt~id
    let at: Date | null = null
    let cursorId: string | null = null
    const sep = cursorRaw.lastIndexOf('~')
    if (sep > 0) {
      const parsed = new Date(cursorRaw.slice(0, sep))
      if (!Number.isNaN(parsed.getTime())) {
        at = parsed
        cursorId = cursorRaw.slice(sep + 1)
      }
    }

    const rows = await prisma.$queryRaw<RawPinRow[]>(Prisma.sql`
      SELECT p."id", p."title", p."thumbPath", p."width", p."height", p."kind", p."isSensitive",
             p."createdAt", u."id" AS author_id, u."username",
             COUNT(l."userId")::bigint AS likes, tt."taglist"
      ${SELECT_BODY}
      WHERE ${matchClause(query, tagSlug)}
        AND (${at}::timestamptz IS NULL OR p."createdAt" < ${at}
             OR (p."createdAt" = ${at} AND p."id" < ${cursorId}))
      GROUP BY p."id", u."id", tt."taglist"
      ORDER BY p."createdAt" DESC, p."id" DESC
      LIMIT ${PAGE + 1}
    `)
    const hasMore = rows.length > PAGE
    const last = rows[PAGE - 1]
    return {
      pins: mapRows(rows.slice(0, PAGE)),
      nextCursor: hasMore && last ? `${last.createdAt.toISOString()}~${last.id}` : null,
    }
  })
}
