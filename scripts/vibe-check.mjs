import puppeteer from 'puppeteer-core'
const API = 'http://127.0.0.1:4000'
const username = process.env.NSFWTEREST_TEST_USERNAME
const mnemonic = process.env.NSFWTEREST_TEST_MNEMONIC
if (!username || !mnemonic) {
  throw new Error('Set NSFWTEREST_TEST_USERNAME and NSFWTEREST_TEST_MNEMONIC for the local test account')
}
const login = await fetch(`${API}/auth/login`, {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ username, mnemonic }),
}).then(r => r.json())
const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: 'new', args: ['--no-sandbox', '--disable-gpu', '--window-size=1440,900'] })
const page = await browser.newPage()
await page.setViewport({ width: 1440, height: 900 })
page.on('pageerror', e => console.log('[pageerror]', e.message.slice(0, 200)))

await page.goto('http://localhost:5173/', { waitUntil: 'networkidle2' })
await page.evaluate((t) => localStorage.setItem('nsfw_token', t), login.token)
await page.reload({ waitUntil: 'networkidle2' })
await new Promise(r => setTimeout(r, 1500))
console.log('лента:', (await page.$$('.masonry .pin')).length, 'карточек')
await page.screenshot({ path: 'docs/feed-full.png' })

const bell = await page.evaluateHandle(() => [...document.querySelectorAll('.topbar .btn')].find(b => b.textContent.includes('уведомления')))
console.log('колокольчик:', await page.evaluate(() => [...document.querySelectorAll('.topbar .btn')].find(b => b.textContent.includes('уведомления')).textContent.trim()))
await bell.asElement().click()
await new Promise(r => setTimeout(r, 1200))
console.log('страница уведомлений:', await page.evaluate(() => location.hash), '| строк:', (await page.$$('.notif')).length)
await page.screenshot({ path: 'docs/notifications.png' })

const readBtn = await page.evaluateHandle(() => [...document.querySelectorAll('.btn')].find(b => b.textContent.includes('прочитан')))
if (readBtn && readBtn.asElement()) {
  await readBtn.asElement().click()
  await new Promise(r => setTimeout(r, 800))
  console.log('после отметки:', (await page.evaluate(() => [...document.querySelectorAll('.topbar .btn')].find(b => b.textContent.includes('уведомления')).textContent)).trim())
}

await page.goto('http://localhost:5173/#/', { waitUntil: 'networkidle2' })
await new Promise(r => setTimeout(r, 800))
const tagged = await page.evaluateHandle(() => {
  const cards = [...document.querySelectorAll('.masonry .pin')]
  for (const c of cards) if (c.querySelector('.pin__tag')) return c.querySelector('.pin__media-link')
  return cards[0]?.querySelector('.pin__media-link')
})
await tagged.asElement().click()
await new Promise(r => setTimeout(r, 1500))
console.log('деталка:', await page.evaluate(() => location.hash), '| похожих:', (await page.$$('.closeup__similar .pin')).length, '| описание:', !!await page.$('.closeup__description'))
await page.screenshot({ path: 'docs/closeup-similar.png' })

await page.goto('http://localhost:5173/#/search/', { waitUntil: 'networkidle2' })
await new Promise(r => setTimeout(r, 1000))
console.log('облако тегов:', (await page.$$('.tagchip')).length, 'тегов')
console.log('проблем нет' )
await browser.close()
