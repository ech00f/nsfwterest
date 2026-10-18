import puppeteer from 'puppeteer-core'
const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] })
const page = await browser.newPage()
const errors = []
page.on('pageerror', e => errors.push(e.message.slice(0, 120)))
await page.goto('http://localhost:5173/#/about', { waitUntil: 'networkidle2' })
const about = await page.evaluate(() => document.body.innerText)
console.log('URL:', page.url()); console.log('ТЕКСТ[:300]:', about.slice(0, 300))
console.log('about открылся:', about.includes('о сайте') && about.includes('фразу') ? 'ДА' : 'НЕТ')
console.log('правила есть:', about.includes('что нельзя') ? 'ДА' : 'НЕТ')

// залогиниться и открыть модалку с импортом
await page.evaluate(() => localStorage.clear())
await page.evaluate(() => localStorage.setItem('nsfw_age_ok', '1'))
const TKN = process.env.TKN
await page.evaluate((t) => localStorage.setItem('nsfw_token', t), TKN)
await page.reload({ waitUntil: 'networkidle2' })
const hasImport = await page.evaluate(() => document.body.innerText.includes('импорт по ссылке') || !!document.querySelector('.topbar'))
console.log('топбар:', hasImport ? 'ДА' : 'НЕТ')
const upBtn = await page.evaluateHandle(() => [...document.querySelectorAll('button')].find(b => b.textContent.includes('+ загрузить')))
await upBtn.asElement().click()
await new Promise(r => setTimeout(r, 600))
const modal = await page.evaluate(() => document.querySelector('.form')?.innerText ?? '')
console.log('модалка с импортом:', modal.includes('импорт по ссылке') ? 'ДА' : 'НЕТ')
console.log('react errors:', errors.length === 0 ? 'нет' : JSON.stringify(errors))
await browser.close()
