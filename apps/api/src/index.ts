import 'dotenv/config'
import Fastify, { type FastifyError, type FastifyReply, type FastifyRequest } from 'fastify'
import cors from '@fastify/cors'
import cookie from '@fastify/cookie'
import jwt from '@fastify/jwt'
import multipart from '@fastify/multipart'
import fastifyStatic from '@fastify/static'
import path from 'node:path'
import { mkdirSync, existsSync, readFileSync } from 'node:fs'
import { prisma } from './db'
import { authRoutes } from './routes/auth'
import { pinRoutes } from './routes/pins'
import { boardRoutes } from './routes/boards'
import { userRoutes } from './routes/users'
import { searchRoutes } from './routes/search'
import { notificationRoutes } from './routes/notifications'
import './types'

const IS_PROD = process.env.NODE_ENV === 'production'

const JWT_SECRET = process.env.JWT_SECRET ?? ''
if (IS_PROD && (JWT_SECRET.length < 16 || JWT_SECRET.startsWith('dev-secret'))) {
  throw new Error('JWT_SECRET обязателен в production: минимум 16 символов, не дефолтный')
}

const STORAGE_ROOT = path.resolve(process.cwd(), 'storage')
mkdirSync(STORAGE_ROOT, { recursive: true })

const app = Fastify({
  logger: { level: process.env.LOG_LEVEL ?? (IS_PROD ? 'info' : 'debug') },
  // за nginx/wg: настоящие ip для рейт-лимитов
  trustProxy: process.env.TRUST_PROXY === 'true',
  bodyLimit: 1024 * 1024,
})

// пустое тело с json content-type = {} (кнопки без payload не должны падать)
app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
  if (body === '' || body === undefined) return done(null, {})
  try {
    done(null, JSON.parse(body as string))
  } catch (err) {
    done(err as Error)
  }
})

// cors: в проде список доменов из env; в деве можно всё
const corsOrigins = (process.env.CORS_ORIGIN ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)
await app.register(cors, corsOrigins.length ? { origin: corsOrigins } : { origin: true })
await app.register(cookie)
await app.register(jwt, { secret: JWT_SECRET || 'dev-secret' })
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
  // приватность против кэширующих прокси (cloudflare): медиа персональные,
  // паблик-кэш раздал бы их без авторизации
  reply.header('cache-control', 'private, max-age=0')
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

// единая точка ошибок: логируем всё, наружу в проде — только код без потрохов
app.setErrorHandler((errInput, req, reply) => {
  const err = errInput as FastifyError
  const status = err.statusCode ?? 500
  if (status >= 500) req.log.error({ err }, 'request failed')
  else req.log.warn({ err }, 'request rejected')
  if (status < 500) return reply.code(status).send({ error: err.message?.slice(0, 200) || 'error' })
  reply.code(500).send({ error: 'error', ...(IS_PROD ? {} : { message: err.message }) })
})

app.get('/health', () => ({ ok: true }))

// живость с точки зрения базы — для мониторинга/проверок перед продом
app.get('/readyz', async (_req, reply) => {
  try {
    await prisma.$queryRaw`SELECT 1`
    return { ok: true }
  } catch {
    return reply.code(503).send({ ok: false })
  }
})

await app.register(authRoutes, { prefix: '/auth' })
await app.register(pinRoutes)
await app.register(boardRoutes)
await app.register(userRoutes)
await app.register(searchRoutes)
await app.register(notificationRoutes)

// ---------- прод: раздаём собранный spa из apps/web/dist ----------
const WEB_DIST = path.resolve(process.cwd(), '../web/dist')
if (existsSync(WEB_DIST)) {
  await app.register(fastifyStatic, {
    root: WEB_DIST,
    prefix: '/',
    decorateReply: false,
  })
  const indexHtml = readFileSync(path.join(WEB_DIST, 'index.html'), 'utf-8')
  // роутер хэшевый, но прямой заход на любой путь должен отдать приложение
  app.setNotFoundHandler((req, reply) => {
    const url = req.raw.url ?? ''
    if (req.method !== 'GET' || url.startsWith('/api') || url.startsWith('/media'))
      return reply.code(404).send({ error: 'not_found' })
    reply.type('text/html').send(indexHtml)
  })
}

const port = Number(process.env.PORT ?? 4000)
const host = process.env.HOST ?? '127.0.0.1'
await app.listen({ port, host })
app.log.info(`nsfwterest api: ${host}:${port}, prod=${IS_PROD}, spa=${existsSync(WEB_DIST)}`)
