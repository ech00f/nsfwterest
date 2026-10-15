import puppeteer from 'puppeteer-core'
const API = 'http://127.0.0.1:4000'
const reg = await fetch(`${API}/auth/register`, {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ username: 'up' + Date.now() % 100000 }),
}).then(r => r.json())
const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: 'new', args: ['--no-sandbox', '--disable-gpu'] })
const page = await browser.newPage()
await page.goto('http://localhost:5173/', { waitUntil: 'networkidle2' })
await page.evaluate((t) => localStorage.setItem('nsfw_token', t), reg.token)
await page.reload({ waitUntil: 'networkidle2' })
await new Promise(r => setTimeout(r, 1000))
await page.click('.topbar .btn') // + загрузить
await new Promise(r => setTimeout(r, 500))
const fileInput = await page.$('input[type="file"]')
await fileInput.uploadFile('/tmp/up_test.jpg')
await new Promise(r => setTimeout(r, 500))
await page.type('input[name="title"]', 'браузерная выкладка')
await page.type('textarea[name="description"]', 'описание из формы')
await page.type('input[name="tags"]', 'формы, теги')
const submit = await page.evaluateHandle(() => [...document.querySelectorAll('.modal .btn')].find(b => /опубликовать/.test(b.textContent)))
await submit.asElement().click()
await new Promise(r => setTimeout(r, 4000))
// найти свежий пин юзера
const pins = await fetch(`${API}/users/${JSON.parse(JSON.stringify(reg.user)).username}/pins`, {
  headers: { authorization: 'Bearer ' + reg.token },
}).then(r => r.json())
const p = pins.pins[0]
console.log('создан пин:', p?.id)
const detail = await fetch(`${API}/pins/${p.id}`, { headers: { authorization: 'Bearer ' + reg.token } }).then(r => r.json())
console.log('title:', JSON.stringify(detail.pin.title))
console.log('tags:', JSON.stringify(detail.pin.tags?.map(t => t.slug)))
console.log('likes-поле, описание придёт после фикса')
await browser.close()
