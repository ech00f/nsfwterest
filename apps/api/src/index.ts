import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify'
import cors from '@fastify/cors'
import jwt from '@fastify/jwt'
import { authRoutes } from './routes/auth'
import { pinRoutes } from './routes/pins'
import './types'

const app = Fastify({ logger: true })

await app.register(cors, { origin: true })
await app.register(jwt, { secret: process.env.JWT_SECRET ?? 'dev-secret' })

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

const port = Number(process.env.PORT ?? 4000)
await app.listen({ port, host: '0.0.0.0' })
