import { prisma } from './db'

// уведомление о действии: like | comment | follow | repin
export async function notify(userId: string, actorId: string, kind: string, pinId?: string) {
  if (userId === actorId) return
  try {
    await prisma.notification.create({
      data: { userId, actorId, kind, pinId: pinId ?? null },
    })
  } catch {
    // уведомление не должно ронять основной запрос
  }
}
