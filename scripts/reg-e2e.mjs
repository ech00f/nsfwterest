// e2e регистрации с тестовым sitekey: до экрана фразы, без react-краша
import puppeteer from 'puppeteer-core'
const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: 'new', args: ['--no-sandbox', '--disable-gpu', '--disable-blink-features=AutomationControlled'] })
const page = await browser.newPage()
const errors = []
page.on('pageerror', e => errors.push(e.message.slice(0, 160)))
await page.setViewport({ width: 1366, height: 850 })
await page.setUserAgent('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36')
await page.goto('http://localhost:5173/#/', { waitUntil: 'networkidle2' })
await page.evaluate(() => localStorage.clear())
await page.reload({ waitUntil: 'networkidle2' })

await page.click('.agegate__btn')
await new Promise(r => setTimeout(r, 600))
const nick = 'e2e' + (Date.now() % 1000000)
await page.type('input[name="username"]', nick)
// ждём turnstile токен (тестовый ключ проходит сам)
let token = ''
for (let i = 0; i < 20; i++) {
  token = await page.evaluate(() => document.querySelector('input[name="cf-turnstile-response"], textarea[name="cf-turnstile-response"]')?.value ?? '')
  if (token && token.length > 20) break
  await new Promise(r => setTimeout(r, 1500))
}
console.log('токен виджета:', token ? 'есть (' + token.length + ')' : 'НЕТ')
const sub = await page.evaluateHandle(() => [...document.querySelectorAll('form button[type="submit"], form .btn--primary')].pop())
await sub.asElement().click()
await new Promise(r => setTimeout(r, 3500))
const body = await page.evaluate(() => document.body.innerText)
console.log('экран фразы:', /записал|фраза|seed/i.test(body) ? 'ДА' : 'НЕТ')
console.log('react page errors:', errors.length === 0 ? 'нет' : JSON.stringify(errors))
console.log('ник в фразе-экране:', body.includes(nick) ? 'да' : 'нет')
console.log('фраза видна:', (body.match(/[a-z]+ [a-z]+ [a-z]+ [a-z]+ [a-z]+ [a-z]+ [a-z]+ [a-z]+ [a-z]+ [a-z]+ [a-z]+ [a-z]+ [a-z]+/)?.[0] ?? 'НЕТ').slice(0, 60))
await browser.close()
