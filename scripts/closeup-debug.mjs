import puppeteer from 'puppeteer-core'
const API = 'http://127.0.0.1:4000'
const reg = await fetch(`${API}/auth/register`, {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ username: 'dbg' + Date.now() % 100000 }),
}).then(r => r.json())
const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] })
const page = await browser.newPage()
page.on('console', m => console.log(`[console.${m.type()}]`, m.text().slice(0, 300)))
page.on('pageerror', e => console.log('[pageerror]', e.message.slice(0, 500)))
await page.goto('http://localhost:5173/', { waitUntil: 'networkidle2' })
await page.evaluate((t) => localStorage.setItem('nsfw_token', t), reg.token)
await page.goto('http://localhost:5173/#/pin/cmv9lgc2h0002spvrtho9c35x', { waitUntil: 'networkidle2' })
await page.reload({ waitUntil: 'networkidle2' })
await new Promise(r => setTimeout(r, 1500))
console.log('body:', await page.evaluate(() => document.body.innerText.slice(0, 200)))
await browser.close()
