import type { FastifyPluginAsync } from 'fastify'
import bcrypt from 'bcryptjs'
import { z } from 'zod'
import { prisma } from '../db'

const registerSchema = z.object({
  username: z.string().min(3).max(24).regex(/^[a-z0-9_]+$/),
  email: z.string().email().transform((e) => e.toLowerCase()),
  password: z.string().min(8).max(100),
})

const loginSchema = z.object({
  email: z.string().email().transform((e) => e.toLowerCase()),
  password: z.string().min(1),
})

function publicUser(u: { id: string; username: string; createdAt: Date }) {
  return { id: u.id, username: u.username, createdAt: u.createdAt.toISOString() }
}

export const authRoutes: FastifyPluginAsync = async (app) => {
  app.post('/register', async (req, reply) => {
    const parsed = registerSchema.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: 'bad_request' })

    const { username, email, password } = parsed.data
    const taken = await prisma.user.findFirst({ where: { OR: [{ email }, { username }] } })
    if (taken) return reply.code(409).send({ error: 'taken' })

    const passwordHash = await bcrypt.hash(password, 10)
    const user = await prisma.user.create({ data: { username, email, passwordHash } })
    const token = app.jwt.sign({ sub: user.id, username: user.username })
    return { token, user: publicUser(user) }
  })

  app.post('/login', async (req, reply) => {
    const parsed = loginSchema.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: 'bad_request' })

    const user = await prisma.user.findUnique({ where: { email: parsed.data.email } })
    if (!user || !(await bcrypt.compare(parsed.data.password, user.passwordHash)))
      return reply.code(401).send({ error: 'invalid_credentials' })

    const token = app.jwt.sign({ sub: user.id, username: user.username })
    return { token, user: publicUser(user) }
  })

  app.post('/refresh', { preHandler: [app.authenticate] }, async (req) => {
    const token = app.jwt.sign({ sub: req.user.sub, username: req.user.username })
    return { token }
  })

  app.get('/me', { preHandler: [app.authenticate] }, async (req) => {
    const user = await prisma.user.findUnique({ where: { id: req.user.sub } })
    return { user: user ? publicUser(user) : null }
  })
}
