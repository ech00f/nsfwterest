import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { prisma } from '../db'
import { agedGuard } from '../guards'

const createSchema = z.object({
  title: z.string().trim().min(1).max(60),
  isPrivate: z.boolean().optional().default(true),
})

export const boardRoutes: FastifyPluginAsync = async (app) => {
  app.post('/boards', { preHandler: [app.authenticate, agedGuard] }, async (req, reply) => {
    const parsed = createSchema.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: 'bad_request' })

    const exists = await prisma.board.findFirst({
      where: { ownerId: req.user.sub, title: parsed.data.title },
    })
    if (exists) return reply.code(409).send({ error: 'board_exists' })

    let board
    try {
      board = await prisma.board.create({
        data: {
          ownerId: req.user.sub,
          title: parsed.data.title,
          isPrivate: parsed.data.isPrivate,
        },
      })
    } catch (e) {
      if ((e as { code?: string }).code === 'P2002')
        return reply.code(409).send({ error: 'board_exists' })
      throw e
    }
    return reply.code(201).send({
      board: { id: board.id, title: board.title, isPrivate: board.isPrivate, pins: 0, cover: null },
    })
  })

  app.get('/boards/my', { preHandler: [app.authenticate] }, async (req) => {
    const boards = await prisma.board.findMany({
      where: { ownerId: req.user.sub },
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

  app.get('/boards/:id', { preHandler: [app.authenticate] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const board = await prisma.board.findUnique({
      where: { id },
      include: { owner: { select: { id: true, username: true } } },
    })
    if (!board) return reply.code(404).send({ error: 'not_found' })
    // приватный борд не раскрываем чужим — 404 вместо 403, чтобы не подтверждать существование
    if (board.isPrivate && board.ownerId !== req.user.sub)
      return reply.code(404).send({ error: 'not_found' })

    const entries = await prisma.boardPin.findMany({
      where: { boardId: id },
      orderBy: { addedAt: 'desc' },
      take: 100,
      include: {
        pin: {
          include: {
            author: { select: { id: true, username: true } },
            _count: { select: { likes: true } },
            repinOf: { select: { id: true, author: { select: { username: true } } } },
          },
        },
      },
    })
    return {
      board: {
        id: board.id,
        title: board.title,
        isPrivate: board.isPrivate,
        isOwner: board.ownerId === req.user.sub,
        owner: board.owner,
      },
      pins: entries.map((e) => ({
        ...e.pin,
        createdAt: e.pin.createdAt.toISOString(),
        likes: e.pin._count.likes,
        _count: undefined,
      })),
    }
  })

  app.post('/boards/:id/pins', { preHandler: [app.authenticate, agedGuard] }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const pinId = (req.body as { pinId?: string })?.pinId
    if (!pinId) return reply.code(400).send({ error: 'bad_request' })

    const board = await prisma.board.findUnique({ where: { id } })
    if (!board || board.ownerId !== req.user.sub) return reply.code(404).send({ error: 'not_found' })

    const pin = await prisma.pin.findUnique({ where: { id: pinId } })
    if (!pin) return reply.code(404).send({ error: 'not_found' })

    await prisma.boardPin.upsert({
      where: { boardId_pinId: { boardId: id, pinId } },
      create: { boardId: id, pinId },
      update: {},
    })
    return { ok: true }
  })

  app.delete('/boards/:id/pins/:pinId', { preHandler: [app.authenticate] }, async (req, reply) => {
    const { id, pinId } = req.params as { id: string; pinId: string }
    const board = await prisma.board.findUnique({ where: { id } })
    if (!board || board.ownerId !== req.user.sub) return reply.code(404).send({ error: 'not_found' })
    await prisma.boardPin.deleteMany({ where: { boardId: id, pinId } })
    return { ok: true }
  })
}
