import 'dotenv/config'
import { readFileSync, writeFileSync } from 'node:fs'
import { tagImage } from '../src/tagger'

async function main() {
  const t0 = Date.now()
  // качаем реальное фото
  const res = await fetch('https://picsum.photos/800/600.jpg', { redirect: 'follow' })
  const buf = Buffer.from(await res.arrayBuffer())
  writeFileSync('/tmp/tagtest.jpg', buf)
  const t1 = Date.now()
  const r = await tagImage(buf)
  const t2 = Date.now()
  console.log('фото скачано за', t1 - t0, 'мс')
  console.log('инференс:', t2 - t1, 'мс')
  console.log('rating:', r.rating, '| sensitive:', r.sensitive)
  console.log('теги:', r.tags.map((t) => t.label).join(', '))
}
main()
