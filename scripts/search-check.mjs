import puppeteer from 'puppeteer-core'

const API = 'http://127.0.0.1:4000'
const reg = await fetch(`${API}/auth/register`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ username: 'uitest' + Date.now() % 100000 }),
}).then(r => r.json())

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/chromium',
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu', '--window-size=1440,900'],
})
const page = await browser.newPage()
await page.setViewport({ width: 1440, height: 900 })
const problems = []
page.on('pageerror', (e) => problems.push(`[pageerror] ${e.message}`))

await page.goto('http://localhost:5173/', { waitUntil: 'networkidle2' })
await page.evaluate((t) => localStorage.setItem('nsfw_token', t), reg.token)
await page.reload({ waitUntil: 'networkidle2' })
await new Promise(r => setTimeout(r, 1200))

// ввод запроса в топбар -> enter
await page.type('.topbar__search', 'тест')
await page.keyboard.press('Enter')
await new Promise(r => setTimeout(r, 1500))
console.log('после enter:', await page.evaluate(() => location.hash + ' :: ' + (document.querySelector('.searchhead p')?.textContent ?? 'НЕТ ЗАГОЛОВКА')))
console.log('карточек в выдаче:', (await page.$$('.masonry .pin')).length)

// клик по тегу на карточке
await page.click('.masonry .pin__tag')
await new Promise(r => setTimeout(r, 1200))
console.log('после клика по тегу:', await page.evaluate(() => location.hash + ' :: ' + (document.querySelector('.searchhead p')?.textContent ?? 'НЕТ')))
console.log('карточек:', (await page.$$('.masonry .pin')).length)

// вкладка «популярные»
const popBtn = await page.evaluateHandle(() => [...document.querySelectorAll('.tab')].find(b => b.textContent.includes('популярные')))
if (popBtn && popBtn.asElement()) {
  await popBtn.asElement().click()
  await new Promise(r => setTimeout(r, 1200))
  console.log('популярные: карточек', (await page.$$('.masonry .pin')).length)
}

await page.screenshot({ path: 'docs/search.png' })
console.log('проблемы:', problems.length ? problems.join('\n') : '(консоль чиста)')
await browser.close()
