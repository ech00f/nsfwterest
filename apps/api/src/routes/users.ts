import type { FastifyPluginAsync } from 'fastify'
import { prisma } from '../db'
import { agedGuard } from '../guards'
import { afterCursor, encodeCursor, PAGE, PIN_INCLUDE, shapePin } from './pins'
import { notify } from '../notify'

export const userRoutes: FastifyPluginAsync = async (app) => {
  app.get('/users/me/saves', { preHandler: [app.authenticate] }, async (req) => {
    const saves = await prisma.save.findMany({
      where: { userId: req.user.sub },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        pin: { include: PIN_INCLUDE },
      },
    })
    return { pins: saves.map((s) => shapePin(s.pin)), nextCursor: null }
  })

  app.get('/users/:username', { preHandler: [app.authenticate] }, async (req, reply) => {
    const { username } = req.params as { username: string }
    const user = await prisma.user.findUnique({
      where: { username },
      include: {
        _count: { select: { followers: true, following: true, pins: true } },
      },
    })
    if (!user) return reply.code(404).send({ error: 'not_found' })
    const isFollowing =
      req.user.sub === user.id
        ? false
        : !!(await prisma.follow.findUnique({
            where: {
              followerId_followeeId: { followerId: req.user.sub, followeeId: user.id },
            },
          }))
    return {
      user: {
        id: user.id,
        username: user.username,
        createdAt: user.createdAt.toISOString(),
        bio: user.bio,
      },
      isMe: req.user.sub === user.id,
      followers: user._count.followers,
      following: user._count.following,
      pins: user._count.pins,
      isFollowing,
    }
  })

  app.get('/users/:username/pins', { preHandler: [app.authenticate] }, async (req, reply) => {
    const { username } = req.params as { username: string }
    const user = await prisma.user.findUnique({ where: { username } })
    if (!user) return reply.code(404).send({ error: 'not_found' })

    const cursorRaw = (req.query as { cursor?: string }).cursor
    const sep = cursorRaw?.lastIndexOf('~') ?? -1
    const cursor =
      cursorRaw && sep > 0
        ? (() => {
            const at = new Date(cursorRaw.slice(0, sep))
            const id = cursorRaw.slice(sep + 1)
            return Number.isNaN(at.getTime()) ? null : { at, id }
          })()
        : null

    const rows = await prisma.pin.findMany({
      where: {
        authorId: user.id,
        reportsCount: { lt: 5 },
        ...(cursor ? afterCursor(cursor) : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: PAGE + 1,
      include: PIN_INCLUDE,
    })
    const hasMore = rows.length > PAGE
    return {
      pins: rows.slice(0, PAGE).map(shapePin),
      nextCursor: hasMore ? encodeCursor(rows[PAGE - 1].createdAt, rows[PAGE - 1].id) : null,
    }
  })

  app.get('/users/:username/boards', { preHandler: [app.authenticate] }, async (req, reply) => {
    const { username } = req.params as { username: string }
    const user = await prisma.user.findUnique({ where: { username } })
    if (!user) return reply.code(404).send({ error: 'not_found' })
    const isMe = req.user.sub === user.id
    // чужой профиль видит только публичные борды
    const boards = await prisma.board.findMany({
      where: { ownerId: user.id, ...(isMe ? {} : { isPrivate: false }) },
      orderBy: { createdAt: 'desc' },
      include: {
        _count: { select: { pins: true } },
        pins: {
          take: 1,
          orderBy: { addedAt: 'desc' },
          include: { pin: { select: { thumbPath: true } } },
        },
      },
    })
    return {
      boards: boards.map((b) => ({
        id: b.id,
        title: b.title,
        isPrivate: b.isPrivate,
        pins: b._count.pins,
        cover: b.pins[0]?.pin.thumbPath ?? null,
      })),
    }
  })

  app.post('/users/:username/follow', { preHandler: [app.authenticate, agedGuard] }, async (req, reply) => {
    const { username } = req.params as { username: string }
    const target = await prisma.user.findUnique({ where: { username } })
    if (!target) return reply.code(404).send({ error: 'not_found' })
    if (target.id === req.user.sub) return reply.code(400).send({ error: 'self_follow' })
    const existing = await prisma.follow.findUnique({
      where: { followerId_followeeId: { followerId: req.user.sub, followeeId: target.id } },
    })
    if (!existing) await notify(target.id, req.user.sub, 'follow')
    await prisma.follow.upsert({
      where: {
        followerId_followeeId: { followerId: req.user.sub, followeeId: target.id },
      },
      create: { followerId: req.user.sub, followeeId: target.id },
      update: {},
    })
    return { isFollowing: true, followers: await prisma.follow.count({ where: { followeeId: target.id } }) }
  })

  app.delete('/users/:username/follow', { preHandler: [app.authenticate] }, async (req, reply) => {
    const { username } = req.params as { username: string }
    const target = await prisma.user.findUnique({ where: { username } })
    if (!target) return reply.code(404).send({ error: 'not_found' })
    await prisma.follow.deleteMany({ where: { followerId: req.user.sub, followeeId: target.id } })
    return { isFollowing: false, followers: await prisma.follow.count({ where: { followeeId: target.id } }) }
  })
}
