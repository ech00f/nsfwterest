import type { FastifyReply, FastifyRequest } from 'fastify'

// возрастной барьер: свежезарегистрированный бот лайкает/постит мгновенно,
// живой человек между регистрацией и первым действием проходит минуты.
const ACCOUNT_AGE_SEC = 60

export async function agedGuard(req: FastifyRequest, reply: FastifyReply) {
  const iat = (req.user as { iat?: number } | undefined)?.iat
  if (!iat) return // старые токены без iat не блокируем
  const age = Date.now() / 1000 - iat
  if (age < ACCOUNT_AGE_SEC) {
    return reply.code(425).send({ error: 'too_early' })
  }
}
