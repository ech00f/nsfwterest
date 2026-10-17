import type { FastifyPluginAsync } from 'fastify'
import { prisma } from '../db'

const KIND_TEXT: Record<string, string> = {
  like: 'лайкнул ваш пин',
  comment: 'прокомментировал ваш пин',
  reply: 'ответил на ваш коммент',
  repin: 'репинул ваш пин',
  follow: 'подписался на вас',
}

export const notificationRoutes: FastifyPluginAsync = async (app) => {
  app.get('/notifications', { preHandler: [app.authenticate] }, async (req) => {
    const { limit } = req.query as { limit?: string }
    const take = Math.min(50, Math.max(1, Number(limit) || 30))
    const [items, unread] = await Promise.all([
      prisma.notification.findMany({
        where: { userId: req.user.sub },
        orderBy: { createdAt: 'desc' },
        take,
        include: {
          actor: { select: { username: true } },
          pin: { select: { id: true, thumbPath: true, title: true } },
        },
      }),
      prisma.notification.count({ where: { userId: req.user.sub, read: false } }),
    ])
    return {
      unread,
      items: items.map((n) => ({
        id: n.id,
        kind: n.kind,
        text: KIND_TEXT[n.kind] ?? 'действие',
        createdAt: n.createdAt.toISOString(),
        actor: n.actor.username,
        pin: n.pin ?? null,
      })),
    }
  })

  app.post('/notifications/read', { preHandler: [app.authenticate] }, async (req) => {
    await prisma.notification.updateMany({
      where: { userId: req.user.sub, read: false },
      data: { read: true },
    })
    return { ok: true }
  })
}
