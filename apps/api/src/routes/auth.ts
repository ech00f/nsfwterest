import type { FastifyPluginAsync } from 'fastify'
import bcrypt from 'bcryptjs'
import { z } from 'zod'
import { prisma } from '../db'
import { generateMnemonic, normalizeMnemonic } from '../mnemonic'

const usernameSchema = z.object({
  username: z.string().min(3).max(24).regex(/^[a-z0-9_]+$/),
})

const loginSchema = z.object({
  username: z.string().min(3).max(24).regex(/^[a-z0-9_]+$/),
  mnemonic: z.string().min(12),
})

function publicUser(u: { id: string; username: string; createdAt: Date }) {
  return { id: u.id, username: u.username, createdAt: u.createdAt.toISOString() }
}

// медиа раздаются по http без заголовков авторизации (теги <img>),
// поэтому вместе с токеном выдаём httpOnly cookie на /media
function setMediaCookie(app: any, reply: any, token: string) {
  reply.setCookie('nsfw_media', token, {
    path: '/media',
    httpOnly: true,
    sameSite: 'lax',
    maxAge: 60 * 60 * 24 * 30,
  })
}

export const authRoutes: FastifyPluginAsync = async (app) => {
  // аккаунт = ник + фраза-сид. фраза показывается один раз при регистрации
  app.post('/register', async (req, reply) => {
    const parsed = usernameSchema.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: 'bad_request' })

    const { username } = parsed.data
    const taken = await prisma.user.findUnique({ where: { username } })
    if (taken) return reply.code(409).send({ error: 'taken' })

    const mnemonic = generateMnemonic(12)
    const passwordHash = await bcrypt.hash(normalizeMnemonic(mnemonic), 10)
    const user = await prisma.user.create({ data: { username, passwordHash } })
    const token = app.jwt.sign({ sub: user.id, username: user.username })
    setMediaCookie(app, reply, token)
    return { token, user: publicUser(user), mnemonic }
  })

  app.post('/login', async (req, reply) => {
    const parsed = loginSchema.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: 'bad_request' })

    const user = await prisma.user.findUnique({ where: { username: parsed.data.username } })
    if (!user || !(await bcrypt.compare(normalizeMnemonic(parsed.data.mnemonic), user.passwordHash)))
      return reply.code(401).send({ error: 'invalid_credentials' })

    const token = app.jwt.sign({ sub: user.id, username: user.username })
    setMediaCookie(app, reply, token)
    return { token, user: publicUser(user) }
  })

  app.post('/refresh', { preHandler: [app.authenticate] }, async (req, reply) => {
    const token = app.jwt.sign({ sub: req.user.sub, username: req.user.username })
    setMediaCookie(app, reply, token)
    return { token }
  })

  app.get('/me', { preHandler: [app.authenticate] }, async (req) => {
    const user = await prisma.user.findUnique({ where: { id: req.user.sub } })
    return { user: user ? publicUser(user) : null }
  })
}
