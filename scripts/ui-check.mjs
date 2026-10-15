import puppeteer from 'puppeteer-core'

const API = 'http://127.0.0.1:4000'
// логин через api, чтобы получить свежий токен
const reg = await fetch(`${API}/auth/register`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ username: 'uitest' + Date.now() % 100000 }),
}).then(r => r.json())
const token = reg.token
console.log('token ok:', !!token)

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/chromium',
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu', '--window-size=1440,900'],
})
const page = await browser.newPage()
await page.setViewport({ width: 1440, height: 900 })

const problems = []
page.on('console', (m) => {
  const t = m.type()
  if (t === 'error' || t === 'warning') problems.push(`[console.${t}] ${m.text()}`)
})
page.on('pageerror', (e) => problems.push(`[pageerror] ${e.message}`))
page.on('requestfailed', (r) => problems.push(`[requestfailed] ${r.url()} ${r.failure()?.errorText}`))
page.on('response', (r) => {
  if (r.status() >= 400 && !r.url().includes('/api/auth/')) problems.push(`[http ${r.status()}] ${r.url()}`)
})

// заходим с токеном
await page.goto('http://localhost:5173/', { waitUntil: 'networkidle2' })
await page.evaluate((t) => localStorage.setItem('nsfw_token', t), token)
await page.reload({ waitUntil: 'networkidle2' })
await new Promise(r => setTimeout(r, 1000))
await new Promise(r => setTimeout(r, 1500))

console.log('--- на лендинге или в ленте?', await page.evaluate(() => document.body.innerText.slice(0, 120).replace(/\n/g, ' | ')))

// клик по первой карточке
const card = await page.$('.pin__media-link')
if (!card) { console.log('!! карточек нет'); }
else {
  await card.click()
  await new Promise(r => setTimeout(r, 1500))
  console.log('--- после клика по карточке:', await page.evaluate(() => location.hash + ' :: ' + document.body.innerText.slice(0, 100).replace(/\n/g, ' | ')))

  // лайк
  const likeBtn = await page.evaluateHandle(() => [...document.querySelectorAll('.closeup__actions .btn')].find(b => b.textContent.includes('♡') || b.textContent.includes('♥')))
  if (likeBtn && likeBtn.asElement()) {
    await likeBtn.asElement().click()
    await new Promise(r => setTimeout(r, 800))
    console.log('--- после лайка:', await page.evaluate(() => [...document.querySelectorAll('.closeup__actions .btn')].map(b => b.textContent.trim()).join(' | ')))
  } else console.log('!! кнопка лайка не найдена')

  // в борд -> пикер -> создать и добавить
  const bordBtn = await page.evaluateHandle(() => [...document.querySelectorAll('.closeup__actions .btn')].find(b => b.textContent.includes('борд')))
  if (bordBtn && bordBtn.asElement()) {
    await bordBtn.asElement().click()
    await new Promise(r => setTimeout(r, 800))
    const hasPicker = await page.$('.boardpicker__create')
    console.log('--- пикер открыт:', !!hasPicker)
    if (hasPicker) {
      await page.type('.boardpicker__create .input', 'тестовая подборка')
      await page.click('.boardpicker__create .btn')
      await new Promise(r => setTimeout(r, 1000))
      console.log('--- после создания подборки:', await page.evaluate(() => document.body.innerText.match(/добавлено|борд|подборка/g)?.slice(0, 5)?.join(' | ')))
      const close = await page.$('.modal__head .btn')
      if (close) { await close.click(); await new Promise(r => setTimeout(r, 500)) }
    }
  }

  // репин
  const repinBtn = await page.evaluateHandle(() => [...document.querySelectorAll('.closeup__actions .btn')].find(b => b.textContent.includes('репин')))
  if (repinBtn && repinBtn.asElement()) {
    await repinBtn.asElement().click()
    await new Promise(r => setTimeout(r, 800))
    console.log('--- после репина:', await page.evaluate(() => [...document.querySelectorAll('.closeup__actions .btn')].map(b => b.textContent.trim()).join(' | ')))
  }

  // коммент
  if (!(await page.$('.comment__form .input'))) {
    console.log('!! форма коммента не найдена. url:', await page.evaluate(() => location.hash))
    console.log('текст страницы:', await page.evaluate(() => document.body.innerText.slice(0, 300).replace(/\n/g, ' | ')))
  }
  await page.type('.comment__form .input', 'проверка кнопок')
  await page.click('.comment__form .btn')
  await new Promise(r => setTimeout(r, 800))
  console.log('--- комменты после отправки:', await page.evaluate(() => [...document.querySelectorAll('.comment__body')].map(c => c.textContent).join(' | ')))

  // топбар: подборки
  const boardsBtn = await page.evaluateHandle(() => [...document.querySelectorAll('.topbar .btn')].find(b => b.textContent.includes('борд')))
  if (boardsBtn && boardsBtn.asElement()) {
    await boardsBtn.asElement().click()
    await new Promise(r => setTimeout(r, 1200))
    console.log('--- страница подборок:', await page.evaluate(() => location.hash + ' :: ' + document.body.innerText.slice(0, 150).replace(/\n/g, ' | ')))
  }
}

console.log('--- проблемы:')
console.log(problems.length ? problems.join('\n') : '(консоль чиста)')
await page.screenshot({ path: 'docs/ui-check.png' })
await browser.close()
