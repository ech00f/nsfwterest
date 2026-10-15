// сид контента: пользователи с био, сгенерированные пины с метаданными,
// лайки, комменты, подписки, репины. запуск: pnpm --filter api exec tsx scripts/seed.ts
import path from 'node:path'
import { mkdir, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import bcrypt from 'bcryptjs'
import { prisma } from '../src/db'
import { generateMnemonic, normalizeMnemonic } from '../src/mnemonic'

const STORAGE = path.resolve(process.cwd(), 'storage')
const PIN_DIR = path.join(STORAGE, 'pins')
const THUMB_DIR = path.join(STORAGE, 'thumbs')

// ---------- геометрия: 8 композиций, 8 палитр, 5 форматов ----------

const PALS: [string, string][] = [
  ['#0d0d0f', '#e5484d'],
  ['#101014', '#f5a524'],
  ['#0e1210', '#2f9e77'],
  ['#0e1015', '#5b8def'],
  ['#12101a', '#b197fc'],
  ['#141414', '#e9e2d8'],
  ['#101112', '#8ab4f8'],
  ['#160f10', '#e07b8a'],
]

const SIZES: [number, number][] = [
  [900, 1200],
  [1200, 900],
  [1000, 1000],
  [800, 1200],
  [1280, 720],
]

function svg(shape: number, [bg, fg]: [string, string], w: number, h: number): string {
  const u = (n: number, of: number) => `${((n / of) * 100).toFixed(1)}%`
  const c = (cx: number, cy: number, r: number, fill: string, extra = '') =>
    `<circle cx="${u(cx, 1)}" cy="${u(cy, 1)}" r="${u(r, 1)}" fill="${fill}" ${extra}/>`
  const body = [
    c(0.6, 0.4, 0.35, fg),
    c(1.1, 0.5, 0.42, fg),
    `<g fill="${fg}"><rect x="0" y="0" width="25%" height="100%"/><rect x="37%" y="0" width="12%" height="100%"/><rect x="62%" y="0" width="18%" height="100%"/><rect x="88%" y="0" width="12%" height="100%"/></g>`,
    `<rect x="0" y="55%" width="100%" height="45%" fill="${fg}"/>`,
    c(0.5, 0.5, 0.42, 'none', `stroke="${fg}" stroke-width="${Math.max(w, h) / 40}"`) +
      c(0.5, 0.5, 0.28, 'none', `stroke="${fg}" stroke-width="${Math.max(w, h) / 40}"`) +
      c(0.5, 0.5, 0.14, 'none', `stroke="${fg}" stroke-width="${Math.max(w, h) / 40}"`),
    `<polygon points="0,0 100%,0 0,100%" fill="${fg}"/>`,
    `<g fill="${fg}"><rect x="10%" y="12%" width="20%" height="20%"/><rect x="40%" y="12%" width="20%" height="20%"/><rect x="70%" y="42%" width="20%" height="20%"/><rect x="10%" y="72%" width="20%" height="20%"/><rect x="40%" y="72%" width="20%" height="20%"/></g>`,
    `<path d="M 0 100 Q 25 25, 50 100 Q 75 175, 100 100 L 100 100 L 0 100 Z" fill="${fg}"/>`,
  ][shape % 8]
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="${bg}"/>${body}</svg>`
}

// ---------- данные ----------

const USERS: { username: string; bio: string }[] = [
  { username: 'mural', bio: 'рисую стены и людей на них' },
  { username: 'ember', bio: 'тёплые кадры из холодного города' },
  { username: 'clay', bio: 'керамика, руки, терпение' },
  { username: 'prism', bio: 'ловлю свет на плёнку' },
  { username: 'ink', bio: 'чернила, бумага, тишина' },
  { username: 'noir', bio: 'ночь, дождь, асфальт' },
]

type PinData = [title: string, tags: string, description: string, sensitive?: true]

const PINS: PinData[] = [
  ['мокрый асфальт', 'город,ночь', 'после дождя город отражает сам себя'],
  ['окно на пять утра', 'ночь,свет', 'синий час, когда спать уже бессмысленно'],
  ['бетонная трибуна', 'бетон,минимализм', 'фанатская зона без фанатов'],
  ['вода держит форму', 'вода,арт', 'медленная волна замирает в кадре'],
  ['красный на белом', 'арт,свет', 'один тон, который держит всё'],
  ['плёнка номер семь', 'плёнка,фото', 'засвет по краю, зато честно'],
  ['провода на закате', 'город,свет', 'провода рисуют закат на своей сетке'],
  ['сон про лестницу', 'сон,графика', 'ступени идут вверх, а потолок всё ближе'],
  ['тело и тень', 'тела', 'свет очерчивает спину', true],
  ['шея', 'тела', 'кожа и утренний свет', true],
  ['кожа при лампе', 'тела', 'тёплый свет на плечах', true],
  ['без одежды, только свет', 'тела', 'ничего лишнего, только геометрия тела', true],
  ['спина в полосах жалюзи', 'тела', 'полосатая тень на лопатках', true],
  ['руки на столе', 'детали,фото', 'руки выдают возраст честнее лица'],
  ['стекло и пар', 'текстуры', 'окно запотело изнутри'],
  ['графит на бумаге', 'графика,арт', 'штрих за штрихом, без ластика'],
  ['ночь длиннее города', 'ночь,город', 'город засыпает, ночь — нет'],
  ['вода уходит', 'вода,минимализм', 'отлив оставляет рисунок на песке'],
  ['бетон и мох', 'бетон,текстуры', 'природа восстанавливает очередь'],
  ['плёнка: перекресток', 'плёнка,город', 'светофор в зеркале лужи'],
  ['свет через воду', 'свет,вода', 'лучи ломаются о глубину'],
  ['графика дождя', 'графика,ночь', 'дождь чертит по стеклу сам'],
  ['детали потолка', 'детали,текстуры', 'смотровая дырка в обычной панельке'],
  ['арт: три полосы', 'арт,минимализм', 'три полосы — уже ритм'],
  ['сон про воду', 'сон,вода', 'тонешь медленно, просыпаешься от будильника'],
  ['фото: расфокус', 'фото,свет', 'не хватает резкости? это и есть кадр'],
  ['город без людей', 'город,минимализм', 'воскресенье, шесть утра'],
  ['ночь и вывеска', 'ночь,свет', 'вывеска осталась дежурить до утра'],
  ['вода: глубина', 'вода,фото', 'под толщей синева густеет'],
  ['бетонная рамка', 'бетон,графика', 'окно как готовая рама'],
  ['плёнка: руки', 'плёнка,детали', 'зерно крупнее — чувства ближе'],
  ['арт: круг на сером', 'арт,графика', 'одна форма, один тон'],
  ['текстура: облупившееся', 'текстуры,детали', 'краска сдаётся слоями'],
  ['свет из окна напротив', 'свет,город', 'кто-то не спит, и это красиво'],
  ['сон про коридор', 'сон,графика', 'двери без конца'],
  ['фото: сетка и тень', 'фото,графика', 'тень легла ровно на решётку'],
]

const COMMENTS = [
  'сильно',
  'вот это свет, держи',
  'хочу принтом на стену',
  'мягко как-то, кайф',
  'палец вверх, буквально',
  'обои на месяц минимум',
  'тон густой, вкус',
  'это в печать можно',
  'насмотрелся, спасибо',
  'графично до мурашек',
  'про свет всё поняла',
  'повторяю на канве, ждите',
  'в ленте это отдыхает глаз',
  'как это вообще снято',
]

function slugify(label: string): string {
  return label.toLowerCase().trim().replace(/[\s_]+/g, '-').replace(/[^\p{L}\p{N}-]/gu, '')
}

async function main() {
  await mkdir(PIN_DIR, { recursive: true })
  await mkdir(THUMB_DIR, { recursive: true })

  // повторный запуск не дублирует сид
  const existing = await prisma.user.findFirst({ where: { username: 'mural' } })
  if (existing) {
    console.log('сид уже стоит, выходим')
    return
  }

  // чистим технических пользователей от проверок (борды сносят первыми — fk)
  for (const p of ['uitest', 'up', 'ordertest', 'bigup', 'noiseup', 'probe', 'chk', 'dbg', 'reporter']) {
    const doomed = await prisma.user.findMany({
      where: { username: { startsWith: p } },
      select: { id: true },
    })
    for (const d of doomed) {
      await prisma.board.deleteMany({ where: { ownerId: d.id } })
      await prisma.user.delete({ where: { id: d.id } }).catch(() => {})
    }
  }

  // ---------- пользователи ----------
  const mnemonics: Record<string, string> = {}
  const users = await Promise.all(
    USERS.map(async (u) => {
      const mnemonic = generateMnemonic()
      mnemonics[u.username] = mnemonic
      return prisma.user.create({
        data: { username: u.username, bio: u.bio, passwordHash: await bcrypt.hash(normalizeMnemonic(mnemonic), 10) },
      })
    }),
  )
  const byName = Object.fromEntries(users.map((u) => [u.username, u]))

  // ---------- пины ----------
  const createdPins: { id: string; authorId: string; tags: string[] }[] = []
  for (let i = 0; i < PINS.length; i++) {
    const [title, tagStr, description, sensitive] = PINS[i]
    const author = users[i % users.length]
    const [w, h] = SIZES[i % SIZES.length]
    const id = randomUUID()

    const media = await sharp(Buffer.from(svg(i, PALS[(i * 3) % PALS.length], w, h)))
      .jpeg({ quality: 82 })
      .toBuffer()
    await writeFile(path.join(PIN_DIR, `${id}.jpg`), media)
    await sharp(media)
      .resize({ width: 640, withoutEnlargement: true })
      .webp({ quality: 80 })
      .toFile(path.join(THUMB_DIR, `${id}.webp`))

    const tags = tagStr.split(',').map((t) => ({ slug: slugify(t), label: t }))
    const pin = await prisma.pin.create({
      data: {
        id,
        authorId: author.id,
        mediaPath: `/media/pins/${id}.jpg`,
        thumbPath: `/media/thumbs/${id}.webp`,
        width: w,
        height: h,
        kind: 'IMAGE',
        title,
        description,
        isSensitive: !!sensitive,
        tags: {
          create: tags.map((t) => ({
            tag: { connectOrCreate: { where: { slug: t.slug }, create: { slug: t.slug, label: t.label } } },
          })),
        },
      },
    })
    createdPins.push({ id: pin.id, authorId: pin.authorId, tags: tags.map((t) => t.slug) })
  }

  // ---------- лайки ----------
  let likes = 0
  for (let j = 0; j < users.length; j++) {
    for (let i = 0; i < createdPins.length; i++) {
      if ((i + j) % 3 !== 0) continue
      const p = createdPins[i]
      if (p.authorId === users[j].id) continue
      await prisma.like.create({ data: { userId: users[j].id, pinId: p.id } }).catch(() => {})
      likes++
    }
  }

  // ---------- комменты ----------
  let comments = 0
  for (let k = 0; k < COMMENTS.length; k++) {
    const p = createdPins[(k * 7) % createdPins.length]
    const u = users[(k + 2) % users.length]
    if (p.authorId === u.id) continue
    await prisma.comment.create({ data: { pinId: p.id, userId: u.id, body: COMMENTS[k] } })
    comments++
  }

  // ---------- подписки ----------
  let follows = 0
  for (let j = 0; j < users.length; j++) {
    for (const target of [users[(j + 1) % users.length], users[(j + 2) % users.length]]) {
      await prisma.follow
        .create({ data: { followerId: users[j].id, followeeId: target.id } })
        .catch(() => {})
      follows++
    }
    // сиды подписываются на живых: лента «подписки» у них оживает
    for (const real of ['wrongman', 'nyx', 'shot']) {
      const t = await prisma.user.findUnique({ where: { username: real } })
      if (!t) continue
      await prisma.follow
        .create({ data: { followerId: users[j].id, followeeId: t.id } })
        .catch(() => {})
      follows++
      // и живым сразу приходит уведомление — колокольчик не пустой
      await prisma.notification
        .create({ data: { userId: t.id, actorId: users[j].id, kind: 'follow' } })
        .catch(() => {})
    }
  }

  // ---------- репины ----------
  let repins = 0
  for (const [toUser, pinIdx] of [
    ['mural', 7],
    ['clay', 28],
    ['ink', 20],
    ['noir', 3],
  ] as const) {
    const src = await prisma.pin.findUnique({ where: { id: createdPins[pinIdx].id } })
    if (!src) continue
    const id = randomUUID()
    const copy = await prisma.pin.create({
      data: {
        id,
        authorId: byName[toUser].id,
        mediaPath: src.mediaPath,
        thumbPath: src.thumbPath,
        width: src.width,
        height: src.height,
        kind: src.kind,
        title: src.title,
        description: src.description,
        isSensitive: src.isSensitive,
        repinOfId: src.id,
      },
    })
    const srcTags = await prisma.pinTag.findMany({ where: { pinId: src.id } })
    await prisma.pinTag.createMany({
      data: srcTags.map((t) => ({ pinId: copy.id, tagId: t.tagId })),
    })
    await prisma.notification
      .create({ data: { userId: src.authorId, actorId: byName[toUser].id, kind: 'repin', pinId: src.id } })
      .catch(() => {})
    repins++
  }

  await writeFile(
    path.resolve(process.cwd(), 'seed-users.json'),
    JSON.stringify(mnemonics, null, 2),
    'utf-8',
  )

  console.log(
    `сид готов: users=${users.length} pins=${createdPins.length} likes=${likes} comments=${comments} follows=${follows} repins=${repins}`,
  )
  console.log('фразы сид-пользователей: apps/api/seed-users.json')
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
