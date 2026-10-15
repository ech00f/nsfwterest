import puppeteer from 'puppeteer-core'
const API = 'http://127.0.0.1:4000'
const reg = await fetch(`${API}/auth/register`, {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ username: 'uitest' + Date.now() % 100000 }),
}).then(r => r.json())
const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: 'new',
  args: ['--no-sandbox', '--disable-gpu', '--window-size=390,844'] })
const page = await browser.newPage()
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true })
await page.goto('http://localhost:5173/', { waitUntil: 'networkidle2' })
await page.evaluate((t) => localStorage.setItem('nsfw_token', t), reg.token)
await page.reload({ waitUntil: 'networkidle2' })
await new Promise(r => setTimeout(r, 1500))
await page.screenshot({ path: 'docs/mobile-feed.png' })
await page.goto('http://localhost:5173/#/boards', { waitUntil: 'networkidle2' })
await new Promise(r => setTimeout(r, 800))
await page.screenshot({ path: 'docs/mobile-boards.png' })
const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
console.log('горизонтальный скролл:', overflow, overflow <= 0 ? '(нет — ок)' : '(ЕСТЬ ПРОБЛЕМА)')
await browser.close()
