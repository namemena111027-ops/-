// Accessibility checks in a real browser (WCAG 2.2 AA oriented).
// 1. Our own checks run everywhere: names, labels, headings, landmarks, ids, contrast, target size,
//    focus visibility, keyboard dialog handling, reduced motion.
// 2. axe-core runs on top when it is installed (it is a devDependency, so it runs in CI). If it cannot
//    be loaded the test is reported as skipped — never as passed.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import type { Page } from 'playwright'
import { DESKTOP, enterDemoAdmin, go, MOBILE, open, PAGES, pickScenario, ready, settle, useBrowser } from './helpers'

useBrowser()

/** Runs in the page. Returns a list of human-readable problems. */
function audit(): string[] {
  const out: string[] = []
  const visible = (el: Element) => {
    const r = (el as HTMLElement).getBoundingClientRect()
    const cs = getComputedStyle(el)
    return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && !el.closest('[aria-hidden="true"], [inert]')
  }
  const describe = (el: Element) => `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${el.className && typeof el.className === 'string' ? '.' + el.className.split(' ').filter(Boolean).slice(0, 2).join('.') : ''} "${(el.textContent ?? '').trim().slice(0, 24)}"`
  const name = (el: Element): string => {
    const aria = el.getAttribute('aria-label')
    if (aria?.trim()) return aria.trim()
    const by = el.getAttribute('aria-labelledby')
    if (by) return by.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ').trim()
    if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) {
      const l = [...(el.labels ?? [])].map((x) => x.textContent ?? '').join(' ').trim()
      if (l) return l
    }
    const t = (el as HTMLElement).innerText?.trim() || el.getAttribute('title')?.trim() || ''
    return t
  }

  if (document.documentElement.lang !== 'zh-Hant-TW') out.push(`html lang = ${document.documentElement.lang}`)
  if (!document.title.trim()) out.push('document has no title')
  const h1s = [...document.querySelectorAll('h1')].filter((h) => !h.closest('[hidden]'))
  if (h1s.length !== 1) out.push(`expected exactly one h1, found ${h1s.length}`)
  let last = 0
  for (const h of document.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
    if (h.closest('dialog:not([open])')) continue
    const lv = Number(h.tagName[1])
    if (last && lv > last + 1) out.push(`heading level skips from h${last} to h${lv}: ${describe(h)}`)
    last = lv
  }
  if (!document.querySelector('main')) out.push('no <main> landmark')
  if (!document.querySelector('nav[aria-label]')) out.push('no labelled <nav>')

  const ids = new Map<string, number>()
  for (const el of document.querySelectorAll('[id]')) ids.set(el.id, (ids.get(el.id) ?? 0) + 1)
  for (const [id, n] of ids) if (n > 1) out.push(`duplicate id "${id}" ×${n}`)
  for (const el of document.querySelectorAll('[aria-labelledby], [aria-describedby], [aria-controls]')) {
    for (const attr of ['aria-labelledby', 'aria-describedby', 'aria-controls']) {
      for (const id of (el.getAttribute(attr) ?? '').split(/\s+/).filter(Boolean)) if (!document.getElementById(id)) out.push(`${attr} points to missing #${id}`)
    }
  }

  const interactive = [...document.querySelectorAll('a[href], button, input, select, textarea, [role="button"], [tabindex]:not([tabindex="-1"])')].filter(visible)
  for (const el of interactive) {
    if (!name(el)) out.push(`no accessible name: ${describe(el)}`)
    if (el instanceof HTMLInputElement && el.type !== 'hidden' && el.type !== 'checkbox' && el.type !== 'radio' && !el.labels?.length && !el.getAttribute('aria-label')) out.push(`input without label: ${describe(el)}`)
    // WCAG 2.2 2.5.8 target size (minimum 24×24), inline text links are exempt
    const r = el.getBoundingClientRect()
    const inline = el.tagName === 'A' && getComputedStyle(el).display === 'inline'
    if (!inline && !(el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')) && (r.width < 24 || r.height < 24)) out.push(`target smaller than 24×24 (${Math.round(r.width)}×${Math.round(r.height)}): ${describe(el)}`)
  }
  for (const svg of document.querySelectorAll('svg')) {
    if (!visible(svg)) continue
    if (svg.getAttribute('aria-hidden') !== 'true' && !(svg.getAttribute('role') === 'img' && (svg.getAttribute('aria-label') || svg.querySelector('title')))) out.push(`svg is neither hidden nor labelled: ${describe(svg.parentElement ?? svg)}`)
  }
  for (const img of document.querySelectorAll('img')) if (!img.hasAttribute('alt')) out.push(`img without alt: ${img.src}`)

  // contrast: compose the colours actually painted behind each text node
  const parse = (c: string): [number, number, number, number] => {
    const m = c.match(/rgba?\(([^)]+)\)/)
    if (!m) return [0, 0, 0, 0]
    const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number)
    return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]
  }
  const over = (top: number[], bottom: number[]) => {
    const a = top[3] + bottom[3] * (1 - top[3])
    if (a === 0) return [0, 0, 0, 0]
    return [0, 1, 2].map((i) => (top[i] * top[3] + bottom[i] * bottom[3] * (1 - top[3])) / a).concat(a)
  }
  const lum = (c: number[]) => {
    const f = (v: number) => {
      v /= 255
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
    }
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2])
  }
  const pageBg = parse(getComputedStyle(document.body).backgroundColor)
  const seen = new Set<Element>()
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const node = walker.currentNode as Text
    const el = node.parentElement
    if (!el || seen.has(el) || !node.textContent?.trim() || !visible(el) || el.closest('.sr-only, option, script, style')) continue
    seen.add(el)
    const range = document.createRange()
    range.selectNodeContents(node)
    const rect = [...range.getClientRects()].find((r) => r.width > 2 && r.height > 2)
    if (!rect || rect.bottom < 0 || rect.top > innerHeight || rect.right < 0 || rect.left > innerWidth) continue
    const x = Math.min(innerWidth - 1, Math.max(0, rect.left + Math.min(rect.width / 2, 6)))
    const y = Math.min(innerHeight - 1, Math.max(0, rect.top + rect.height / 2))
    const stack = document.elementsFromPoint(x, y)
    // text covered by something else (a toast, a sticky bar) is not what the user sees there: skip it
    if (stack[0] && stack[0] !== el && !el.contains(stack[0]) && !stack[0].contains(el)) continue
    let bg = [0, 0, 0, 0]
    const paint = (layer: Element) => {
      const cs = getComputedStyle(layer)
      if (cs.backgroundImage !== 'none') return false
      bg = over(bg, parse(cs.backgroundColor))
      return true
    }
    for (const layer of stack) {
      if (layer !== el && el.contains(layer)) continue
      // continuous-corner surfaces paint their fill on a child layer (pointer-events: none, so
      // elementsFromPoint never returns it); it sits above the host's own background
      const before = getComputedStyle(layer, '::before')
      if (before.content !== 'none' && before.position === 'absolute' && before.inset === '0px' && before.backgroundImage === 'none') {
        bg = over(bg, parse(before.backgroundColor))
      }
      const fill = layer.querySelector(':scope > .sf-bg, :scope > .sf-shadow > .sf-bg')
      if (fill && !paint(fill)) {
        bg = [-1, -1, -1, -1]
        break
      }
      if (bg[3] >= 0.995) break
      if (!paint(layer)) {
        bg = [-1, -1, -1, -1]
        break
      }
      if (bg[3] >= 0.995) break
    }
    if (bg[0] < 0) continue // gradients and images: not measurable this way, covered by axe
    bg = over(bg, pageBg[3] ? pageBg : [255, 255, 255, 1])
    const cs = getComputedStyle(el)
    const fg = over(parse(cs.color), bg)
    const l1 = lum(fg)
    const l2 = lum(bg)
    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
    const size = parseFloat(cs.fontSize)
    const bold = Number(cs.fontWeight) >= 700
    const large = size >= 24 || (bold && size >= 18.66)
    const need = large ? 3 : 4.5
    if (ratio + 0.01 < need) out.push(`contrast ${ratio.toFixed(2)} < ${need}: ${describe(el)} (${cs.color} on rgb(${bg.slice(0, 3).map(Math.round).join(',')}))`)
  }
  return [...new Set(out)]
}

async function check(page: Page, label: string) {
  const problems = await page.evaluate(audit)
  assert.deepEqual(problems, [], `${label}\n  ${problems.join('\n  ')}`)
}

for (const [device, opts] of [
  ['手機', MOBILE],
  ['桌面', DESKTOP],
] as const) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`無障礙檢查：所有頁面（${device}・${scheme === 'light' ? '淺色' : '深色'}）`, async () => {
      const { page, close } = await open({ ...opts, colorScheme: scheme })
      try {
        for (const p of PAGES) {
          await go(page, p.hash)
          await check(page, `${device} ${scheme} ${p.hash}`)
        }
        await enterDemoAdmin(page)
        for (const s of ['overview', 'events', 'reports', 'trips', 'announcements', 'schedule', 'audit', 'system']) {
          await go(page, `/admin/${s}`)
          await check(page, `${device} ${scheme} /admin/${s}`)
        }
      } finally {
        await close()
      }
    })
  }
}

for (const scheme of ['light', 'dark'] as const)
test(`無障礙檢查：各種車況狀態都有文字標示，不只靠顏色（${scheme === 'light' ? '淺色' : '深色'}）`, async () => {
  const { page, close } = await open({ ...MOBILE, colorScheme: scheme })
  try {
    for (const [scenario, badge] of [
      ['校方確認延誤', '延誤'],
      ['校方確認取消', '取消'],
      ['已確認按表定行駛', '按表定'],
      ['資料已過期', '已過期'],
      ['等了很久，沒有資料', '尚未確認'],
      ['晚上查看隔天班次', '表定'],
    ] as const) {
      await pickScenario(page, scenario)
      assert.equal((await page.locator('.status-card .badge, .status-card [class*="badge"]').first().innerText()).trim(), badge, scenario)
      await check(page, scenario)
    }
  } finally {
    await close()
  }
})

test('鍵盤操作：第一個 Tab 是「跳到主要內容」，每個焦點都清楚可見', async () => {
  const { page, close } = await open(DESKTOP)
  try {
    await page.keyboard.press('Tab')
    assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), '跳到主要內容')
    let checked = 0
    for (let i = 0; i < 40; i++) {
      const ring = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null
        if (!el || el === document.body) return 'end'
        const cs = getComputedStyle(el)
        const visibleOutline = cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2
        return visibleOutline || (cs.boxShadow !== 'none' && cs.boxShadow !== '') ? 'ok' : `${el.tagName} ${el.textContent?.trim().slice(0, 20)} outline=${cs.outlineStyle} ${cs.outlineWidth}`
      })
      if (ring === 'end') break // walked past the last focusable element
      assert.equal(ring, 'ok', `第 ${i + 1} 個焦點`)
      checked++
      await page.keyboard.press('Tab')
    }
    assert.ok(checked >= 12, `只檢查到 ${checked} 個可聚焦元素`)
  } finally {
    await close()
  }
})

test('鍵盤操作：對話框開啟時焦點移入，Esc 關閉後焦點回到原按鈕', async () => {
  const { page, close } = await open(MOBILE)
  try {
    const trigger = page.getByRole('button', { name: /聯絡校方/ })
    await trigger.focus()
    await page.keyboard.press('Enter')
    const dlg = page.getByRole('dialog', { name: '聯絡校方與安全提醒' })
    await dlg.waitFor()
    assert.ok(await page.evaluate(() => !!document.activeElement?.closest('dialog')), '焦點在對話框內')
    await page.keyboard.press('Escape')
    await dlg.waitFor({ state: 'hidden' })
    assert.ok(await page.evaluate(() => document.activeElement?.textContent?.includes('聯絡校方')), '焦點回到觸發按鈕')
  } finally {
    await close()
  }
})

test('減少動態效果：系統設定減少動態時，轉場與動畫實際上被關閉；一般設定下仍有動效', async () => {
  const durations = async (reduced: boolean) => {
    const { page, close } = await open({ ...MOBILE, reducedMotion: reduced ? 'reduce' : 'no-preference' })
    try {
      await page.getByRole('button', { name: /聯絡校方/ }).click()
      await page.getByRole('dialog').waitFor()
      return await page.evaluate(() => {
        const ms = (v: string) => Math.max(...v.split(',').map((x) => parseFloat(x) * (x.trim().endsWith('ms') ? 1 : 1000)))
        const els = [...document.querySelectorAll('.btn, .tab, .sf, .dlg-panel, dialog, .page')]
        return {
          transition: Math.max(...els.map((e) => ms(getComputedStyle(e).transitionDuration))),
          animation: Math.max(...els.map((e) => ms(getComputedStyle(e).animationDuration))),
        }
      })
    } finally {
      await close()
    }
  }
  const normal = await durations(false)
  const reduced = await durations(true)
  assert.ok(normal.transition >= 100 || normal.animation >= 100, `一般設定應有動效：${JSON.stringify(normal)}`)
  assert.ok(reduced.transition <= 1 && reduced.animation <= 1, `減少動態時應關閉：${JSON.stringify(reduced)}`)
})

const require = createRequire(import.meta.url)
let axePath: string | null = null
try {
  axePath = require.resolve('axe-core/axe.min.js')
} catch {
  axePath = null
}

test('axe-core 自動檢查（WCAG 2.0/2.1/2.2 A、AA；嚴重與重大問題視為失敗）', { skip: axePath ? false : 'axe-core 未安裝（本機離線環境），此項未執行' }, async () => {
  const src = fs.readFileSync(axePath as string, 'utf8')
  const bad: string[] = []
  let pages = 0
  for (const opts of [MOBILE, DESKTOP]) {
    const { page, close } = await open(opts)
    try {
      const targets = [...PAGES.map((p) => p.hash), 'admin:overview', 'admin:trips', 'admin:announcements', 'admin:audit']
      for (const h of targets) {
        if (h.startsWith('admin:')) {
          if (h === 'admin:overview') await enterDemoAdmin(page)
          await go(page, `/admin/${h.slice(6)}`)
        } else await go(page, h)
        await ready(page)
        await settle(page)
        await page.addScriptTag({ content: src })
        const res = await page.evaluate(async () => {
          const axe = (window as unknown as { axe: { run: (ctx: Document, o: object) => Promise<{ violations: { id: string; impact: string; help: string; nodes: { target: string[] }[] }[] }> } }).axe
          const r = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } })
          return r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.slice(0, 3).map((n) => n.target.join(' ')) }))
        })
        if (res.length) console.log(`axe ${opts === MOBILE ? 'mobile' : 'desktop'} ${h}:`, JSON.stringify(res))
        for (const v of res) if (v.impact === 'serious' || v.impact === 'critical') bad.push(`${opts === MOBILE ? '手機' : '桌面'} ${h} ${v.id} (${v.impact}): ${v.nodes.join(', ')}`)
        pages++
      }
    } finally {
      await close()
    }
  }
  // every page is scanned before failing, so one run shows the complete list
  assert.deepEqual(bad, [], `\n  ${bad.join('\n  ')}`)
  assert.equal(pages, 2 * (PAGES.length + 4))
})
