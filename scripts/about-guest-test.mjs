import puppeteer from 'puppeteer-core'
const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: 'new', args: ['--no-sandbox'] })
const page = await browser.newPage()
const errors = []
page.on('pageerror', e => errors.push(e.message.slice(0, 100)))
await page.goto('http://localhost:5173/#/about', { waitUntil: 'networkidle2' })
await page.evaluate(() => localStorage.clear())
await page.reload({ waitUntil: 'networkidle2' })
await new Promise(r => setTimeout(r, 2500))
console.log('URL:', page.url())
const dom = await page.evaluate(() => {
  const lead = document.querySelector('.about__lead')
  const back = document.querySelector('.about__back')
  return {
    leadVisible: !!lead && lead.getBoundingClientRect().height > 0,
    leadText: lead?.textContent?.slice(0, 80) ?? null,
    back: !!back,
    sections: document.querySelectorAll('.about__head').length,
    listItems: document.querySelectorAll('.about__list li').length,
  }
})
console.log('гость видит about:', dom.leadVisible ? 'ДА' : 'НЕТ')
console.log('lead:', dom.leadText)
console.log('кнопка назад:', dom.back ? 'ДА' : 'НЕТ')
console.log('секций заголовков:', dom.sections, '| пунктов правил:', dom.listItems)
console.log('react errors:', errors.length === 0 ? 'нет' : JSON.stringify(errors))
await browser.close()
