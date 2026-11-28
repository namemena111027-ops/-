import { after, before } from 'node:test'
import fs from 'node:fs'
import path from 'node:path'
import { chromium, type Browser, type BrowserContextOptions, type Page } from 'playwright'
import { serveDist } from './server'

export const DEMO_LABEL = '展示模式｜所有車況與站點資料均為模擬，不代表真實校車資訊。'
export const MOBILE: BrowserContextOptions = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }
export const DESKTOP: BrowserContextOptions = { viewport: { width: 1440, height: 900 } }
export const SHOTS = path.resolve('test-results/screens')

let browser: Browser
let server: Awaited<ReturnType<typeof serveDist>>
export const env = { url: '' }

/** Registers one browser + one static server for the whole test file. */
export function useBrowser() {
  before(async () => {
    server = await serveDist()
    env.url = server.url
    browser = await chromium.launch()
    fs.mkdirSync(SHOTS, { recursive: true })
  })
  after(async () => {
    await browser?.close()
    await server?.close()
  })
}

export interface Opened {
  page: Page
  errors: string[]
  close: () => Promise<void>
}

/** Fresh context (empty storage) per call, with console / page errors collected. */
export async function open(opts: BrowserContextOptions = MOBILE, hash = '/'): Promise<Opened> {
  const ctx = await browser.newContext({ locale: 'zh-TW', timezoneId: 'Asia/Taipei', ...opts })
  // tsx/esbuild wraps named functions with a __name() helper; functions passed to page.evaluate need it in the page too
  await ctx.addInitScript({ content: 'globalThis.__name = (f) => f' })
  const page = await ctx.newPage()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`)
  })
  await page.goto(`${env.url}#${hash}`)
  await ready(page)
  return { page, errors, close: () => ctx.close() }
}

/** Waits until the page has its heading and no loading placeholder. */
export async function ready(page: Page) {
  await page.locator('main h1').first().waitFor({ state: 'attached' })
  await page.waitForFunction(() => !document.querySelector('.state-loading'))
  await page.evaluate(() => document.fonts?.ready)
}

export async function go(page: Page, hash: string) {
  await page.evaluate((h) => (window.location.hash = h), hash)
  await page.waitForFunction((h) => window.location.hash === `#${h}`, hash)
  await ready(page)
}

export async function h1(page: Page) {
  return (await page.locator('main h1').first().innerText()).trim()
}

export const PAGES: { hash: string; title: RegExp }[] = [
  { hash: '/', title: /今天的校車/ },
  { hash: '/routes', title: /^路線$/ },
  { hash: '/routes/demo-am', title: /草屯線・上學（示範）/ },
  { hash: '/stops/stop-c?route=demo-am', title: /示範站 C/ },
  { hash: '/report', title: /回報校車狀況/ },
  { hash: '/notices', title: /^通知$/ },
  { hash: '/history', title: /歷史紀錄/ },
  { hash: '/about', title: /關於校車等車/ },
  { hash: '/admin', title: /管理中心/ },
]

export async function enterDemoAdmin(page: Page) {
  await go(page, '/admin')
  await page.getByRole('button', { name: '以展示管理人員進入' }).click()
  await page.getByRole('navigation', { name: '管理中心' }).waitFor()
}

export async function pickScenario(page: Page, label: string) {
  await go(page, '/')
  const toggle = page.getByRole('button', { name: '切換情境' })
  if (await toggle.isVisible()) await toggle.click()
  await page.getByRole('group', { name: '展示情境' }).getByRole('button', { name: new RegExp(label) }).click()
  await page.getByText(`已切換展示情境：${label}`).first().waitFor()
  await ready(page)
}
