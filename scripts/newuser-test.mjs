import puppeteer from 'puppeteer-core'
const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] })
const page = await browser.newPage()
await page.setViewport({ width: 1440, height: 900 })
const net = []
page.on('response', r => { if (r.status() >= 400) net.push(`[${r.status()}] ${r.url().slice(-60)}`) })
await page.goto('https://nsfwterest.xyz/', { waitUntil: 'networkidle2', timeout: 30000 })
await page.evaluate(() => localStorage.clear())
await page.reload({ waitUntil: 'networkidle2' })
await page.click('.agegate__btn')
await new Promise(r => setTimeout(r, 400))
await page.type('input[name="username"]', 'newbie' + Date.now() % 100000)
await page.keyboard.press('Enter')
await new Promise(r => setTimeout(r, 2500))
const seedShown = await page.evaluate(() => document.body.textContent.includes('фраза-сид'))
if (seedShown) {
  const btn = await page.evaluateHandle(() => [...document.querySelectorAll('button')].find(b => b.textContent.includes('записал фразу')))
  await btn.asElement().click()
  await new Promise(r => setTimeout(r, 2000))
}
await page.goto('https://nsfwterest.xyz/#/', { waitUntil: 'networkidle2' })
await new Promise(r => setTimeout(r, 1500))
const cards = (await page.$$('.masonry .pin')).length
const imgs = await page.evaluate(() => [...document.querySelectorAll('.masonry img')].filter(i => i.complete && i.naturalWidth > 0).length)
console.log('регистрация прошла, экран фразы:', seedShown)
console.log('карточек в ленте новичка:', cards, '| картинок догрузилось:', imgs)
console.log('сетевые ошибки:', net.length ? net.slice(0, 3) : 'чисто')
await page.screenshot({ path: 'docs/prod-newbie-feed.png' })
await browser.close()
