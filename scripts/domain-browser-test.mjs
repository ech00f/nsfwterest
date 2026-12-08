import puppeteer from 'puppeteer-core'

const BASE_URL = (process.env.NSFWTEREST_BASE_URL ?? 'http://localhost:5173').replace(/\/$/, '')
const target = new URL(BASE_URL)
if (!['localhost', '127.0.0.1', '::1'].includes(target.hostname) && process.env.NSFWTEREST_ALLOW_REMOTE !== '1') {
  throw new Error('Set NSFWTEREST_ALLOW_REMOTE=1 to run this mutating browser check against a remote instance')
}
const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] })
const page = await browser.newPage()
await page.setViewport({ width: 1440, height: 900 })
const errors = []
page.on('pageerror', e => errors.push('pageerror: ' + e.message.slice(0, 120)))
page.on('response', r => { if (r.status() >= 400) errors.push(`[${r.status()}] ${r.url().slice(-70)}`) })
const authDump = []
page.on('response', async r => {
  if (r.url().includes('/auth/')) authDump.push(`[${r.status()}] ${r.url().slice(-40)} :: ${(await r.text().catch(() => '')).slice(0, 150)}`)
})

await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle2', timeout: 30000 })
console.log('домен открылся:', (await page.content()).includes('NSFW') ? 'NSFW*TEREST на экране' : 'ЧТО-ТО НЕ ТО')

// регистрация через форму
await page.type('input[name="username"]', 'browserprod' + Date.now() % 100000)
await page.keyboard.press('Enter')
await new Promise(r => setTimeout(r, 2500))
const token = await page.evaluate(() => localStorage.getItem('nsfw_token'))
console.log('регистрация в браузере:', token ? 'токен получен' : 'ПРОВАЛ')
console.log('ответы /auth/*:', authDump.length ? authDump : '—')
// экран с фразой: подтверждаем, что записали
const gotSeed = await page.evaluate(() => document.body.textContent.includes('фраза-сид'))
console.log('экран фразы показан:', gotSeed)
if (gotSeed) {
  const enterFeed = await page.evaluateHandle(() => [...document.querySelectorAll('button')].find(b => b.textContent.includes('записал фразу')))
  await enterFeed.asElement().click()
  await new Promise(r => setTimeout(r, 1500))
}

// выкладка через модал
await page.click('.topbar .btn')
await new Promise(r => setTimeout(r, 600))
const fileInput = await page.$('input[type="file"]')
await fileInput.uploadFile('/tmp/domain_up.jpg')
await new Promise(r => setTimeout(r, 400))
await page.type('input[name="title"]', 'картинка из браузерного теста')
await page.type('textarea[name="description"]', 'тестовая загрузка')
await page.type('input[name="tags"]', 'прод, браузер')
const submit = await page.evaluateHandle(() => [...document.querySelectorAll('.modal .btn')].find(b => /опубликовать/.test(b.textContent)))
await submit.asElement().click()
await new Promise(r => setTimeout(r, 4000))

// карточка с картинкой должна появиться в ленте
await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle2' })
await new Promise(r => setTimeout(r, 1500))
const imgs = await page.evaluate(() => [...document.querySelectorAll('.masonry img')]
  .filter(i => i.complete && i.naturalWidth > 0).length)
console.log('картинки реально загрузились в ленте:', imgs, 'из', (await page.$$('.masonry img')).length)

// медиа-запросы: все должны быть 200 (иначе 401 = cookie не пошла)
console.log('ошибки сети/страницы:', errors.length ? errors.slice(0, 4) : 'чисто')
await page.screenshot({ path: 'docs/domain-test.png' })
await browser.close()
console.log('скрин: docs/domain-test.png')
