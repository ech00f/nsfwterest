// перетегировать все пины моделью wd-swinv2-tagger-v3.
// запуск: pnpm --filter api exec tsx scripts/retag.ts [limit]
import { readFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import { prisma } from '../src/db'
import { tagImage } from '../src/tagger'

const STORAGE = path.resolve(process.cwd(), 'storage')
const limit = Number(process.argv[2] ?? 0)

async function main() {
  const pins = await prisma.pin.findMany({
    orderBy: { createdAt: 'desc' },
    ...(limit ? { take: limit } : {}),
    select: { id: true, mediaPath: true },
  })
  console.log('пинов к перетегу:', pins.length)

  let done = 0
  let failed = 0
  for (const pin of pins) {
    const file = path.join(STORAGE, pin.mediaPath.replace('/media/', ''))
    if (!existsSync(file)) {
      console.log(`[skip] ${pin.id}: файла нет`)
      failed++
      continue
    }
    try {
      const t = await tagImage(readFileSync(file))
      await prisma.pinTag.deleteMany({ where: { pinId: pin.id } })
      if (t.tags.length) {
        await prisma.$transaction(
          t.tags.map((tag) =>
            prisma.pinTag.create({
              data: {
                pin: { connect: { id: pin.id } },
                tag: {
                  connectOrCreate: {
                    where: { slug: tag.slug },
                    create: { slug: tag.slug, label: tag.label },
                  },
                },
              },
            }),
          ),
        )
      }
      await prisma.pin.update({ where: { id: pin.id }, data: { isSensitive: t.sensitive } })
      done++
      console.log(
        `[ok] ${pin.id.slice(0, 8)}: rating=${t.rating} sensitive=${t.sensitive} теги=${t.tags.map((x) => x.label).join(', ')}`,
      )
    } catch (e) {
      failed++
      failed++
      const msg = (e as Error).message.split('\n')[0].slice(0, 120)
      console.log(`[fail] ${pin.id.slice(0, 8)}: ${msg}`)
    }
  }
  console.log(`готово: ${done} перетегировано, ${failed} с ошибками`)
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
