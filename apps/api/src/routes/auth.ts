import type { FastifyPluginAsync } from 'fastify'
import bcrypt from 'bcryptjs'
import { z } from 'zod'
import { prisma } from '../db'
import { generateMnemonic, normalizeMnemonic } from '../mnemonic'
import { rateLimit } from '../ratelimit'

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
// secure-флаг только за https — иначе браузер молча выбросит cookie
function setMediaCookie(reply: any, token: string) {
  reply.setCookie('nsfw_media', token, {
    path: '/media',
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.COOKIE_SECURE === 'true',
    maxAge: 60 * 60 * 24 * 30,
  })
}

export const authRoutes: FastifyPluginAsync = async (app) => {
  // аккаунт = ник + фраза-сид. фраза показывается один раз при регистрации
  app.post('/register', async (req, reply) => {
    // за vite-прокси все ip равны 127.0.0.1 — лимит глобальный на дев; в бою включить trustProxy
    if (!rateLimit(`register:${req.ip}`, 20, 3_600_000))
      return reply.code(429).send({ error: 'rate_limited' })
    // honeypot: настоящий фронт всегда присылает поле company (пустое у людей).
    // боты постят напрямую без формы -> поля нет -> декой.
    const honeypot = (req.body as Record<string, unknown> | undefined)?.company
    if (typeof honeypot !== 'string' || honeypot.trim() !== '') {
      req.log.warn({ ip: req.ip }, 'register honeypot triggered')
      // притворяемся успехом: бот доволен, база чистая
      const decoy = generateMnemonic(12)
      return reply.code(201).send({ token: 'decoy', user: { username: 'ghost', bio: null }, mnemonic: decoy })
    }

    const parsed = usernameSchema.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: 'bad_request' })

    // turnstile: проверка токена у cloudflare. без TURNSTILE_SECRET (локальная
    // разработка) проверка пропускается — на проде секрет всегда задан.
    const TURNSTILE_SECRET = process.env.TURNSTILE_SECRET
    if (TURNSTILE_SECRET) {
      const token = (req.body as Record<string, unknown>).turnstileToken
      if (typeof token !== 'string' || !token) return reply.code(403).send({ error: 'captcha' })
      try {
        const fd = new URLSearchParams({ secret: TURNSTILE_SECRET, response: token, remoteip: req.ip })
        const vr = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: fd.toString(),
          signal: AbortSignal.timeout(6000),
        })
        const verdict = (await vr.json()) as { success?: boolean }
        if (!verdict.success) return reply.code(403).send({ error: 'captcha' })
      } catch (e) {
        // сам cloudflare недоступен — не блокируем живых людей
        req.log.warn({ err: (e as Error).message }, 'turnstile siteverify unreachable')
      }
    }

    const { username } = parsed.data
    const taken = await prisma.user.findUnique({ where: { username } })
    if (taken) return reply.code(409).send({ error: 'taken' })

    const mnemonic = generateMnemonic(12)
    const passwordHash = await bcrypt.hash(normalizeMnemonic(mnemonic), 10)
    const user = await prisma.user.create({ data: { username, passwordHash } })
    const token = app.jwt.sign({ sub: user.id, username: user.username })
    setMediaCookie(reply, token)
    return { token, user: publicUser(user), mnemonic }
  })

  app.post('/login', async (req, reply) => {
    const parsed = loginSchema.safeParse(req.body)
    if (!parsed.success) return reply.code(400).send({ error: 'bad_request' })

    const user = await prisma.user.findUnique({ where: { username: parsed.data.username } })
    const DUMMY_HASH = '$2a$10$N9qo8uLOickgx2ZMRZ4Mye1QaG6mZg3Zg2G9yKq9vKq7vKq7vKq7u'
    const matched = await bcrypt.compare(
      normalizeMnemonic(parsed.data.mnemonic),
      user?.passwordHash ?? DUMMY_HASH,
    )
    const ok = !!user && matched
    if (user?.banned) return reply.code(403).send({ error: 'banned' })
    if (ok) {
      const token = app.jwt.sign({ sub: user!.id, username: user!.username })
      setMediaCookie(reply, token)
      return { token, user: publicUser(user!) }
    }

    // неудача: брутфорс-защита фразы, счёт только проваленных попыток
    if (!rateLimit(`loginfail:${req.ip}:${parsed.data.username}`, 10, 900_000))
      return reply.code(429).send({ error: 'rate_limited' })
    return reply.code(401).send({ error: 'invalid_credentials' })
  })

  app.post('/refresh', { preHandler: [app.authenticate] }, async (req, reply) => {
    const token = app.jwt.sign({ sub: req.user.sub, username: req.user.username })
    setMediaCookie(reply, token)
    return { token }
  })

  app.get('/me', { preHandler: [app.authenticate] }, async (req) => {
    const user = await prisma.user.findUnique({ where: { id: req.user.sub } })
    // забаненный вылетает из сессии на ближайшем /me
    if (user?.banned) return { user: null }
    return { user: user ? publicUser(user) : null }
  })
}
