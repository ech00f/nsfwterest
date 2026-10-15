import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify'
import cors from '@fastify/cors'
import cookie from '@fastify/cookie'
import jwt from '@fastify/jwt'
import multipart from '@fastify/multipart'
import fastifyStatic from '@fastify/static'
import path from 'node:path'
import { mkdirSync } from 'node:fs'
import { authRoutes } from './routes/auth'
import { pinRoutes } from './routes/pins'
import { boardRoutes } from './routes/boards'
import { userRoutes } from './routes/users'
import { searchRoutes } from './routes/search'
import { notificationRoutes } from './routes/notifications'
import './types'

const STORAGE_ROOT = path.resolve(process.cwd(), 'storage')
mkdirSync(STORAGE_ROOT, { recursive: true })

const app = Fastify({ logger: true })

// пустое тело с json content-type = {} (кнопки без payload не должны падать)
app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
  if (body === '' || body === undefined) return done(null, {})
  try {
    done(null, JSON.parse(body as string))
  } catch (err) {
    done(err as Error)
  }
})

await app.register(cors, { origin: true })
await app.register(cookie)
await app.register(jwt, { secret: process.env.JWT_SECRET ?? 'dev-secret' })
await app.register(multipart)
await app.register(fastifyStatic, {
  root: STORAGE_ROOT,
  prefix: '/media',
  decorateReply: false,
})

// <img> не умеет заголовки авторизации — медиа пускаем только по httpOnly
// cookie, которую выдаёт /auth вместе с токеном
app.addHook('onRequest', async (req: FastifyRequest, reply: FastifyReply) => {
  const url = req.raw.url ?? ''
  if (!url.startsWith('/media/')) return
  const token = req.cookies?.nsfw_media ?? req.headers.authorization?.replace('Bearer ', '')
  if (!token) return reply.code(401).send({ error: 'unauthorized' })
  try {
    app.jwt.verify(token)
  } catch {
    return reply.code(401).send({ error: 'unauthorized' })
  }
})

app.decorate('authenticate', async (req: FastifyRequest, reply: FastifyReply) => {
  try {
    await req.jwtVerify()
  } catch {
    return reply.code(401).send({ error: 'unauthorized' })
  }
})

app.get('/health', () => ({ ok: true }))

await app.register(authRoutes, { prefix: '/auth' })
await app.register(pinRoutes)
await app.register(boardRoutes)
await app.register(userRoutes)
await app.register(searchRoutes)
await app.register(notificationRoutes)

const port = Number(process.env.PORT ?? 4000)
await app.listen({ port, host: '0.0.0.0' })
