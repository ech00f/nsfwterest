import type { FastifyPluginAsync } from 'fastify'
import { prisma } from '../db'

export const pinRoutes: FastifyPluginAsync = async (app) => {
  // этап 1: лента за auth-стеной, физически пустая до появления upload
  app.get('/feed', { preHandler: [app.authenticate] }, async () => {
    const pins = await prisma.pin.findMany({
      orderBy: { createdAt: 'desc' },
      take: 30,
      include: { author: { select: { id: true, username: true } } },
    })
    return {
      pins: pins.map((p) => ({
        id: p.id,
        title: p.title,
        thumbPath: p.thumbPath,
        width: p.width,
        height: p.height,
        kind: p.kind,
        isSensitive: p.isSensitive,
        createdAt: p.createdAt.toISOString(),
        author: p.author,
      })),
      nextCursor: null,
    }
  })
}
