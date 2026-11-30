// Layout and visual-integrity checks: no sideways scrolling, shadows never clipped, continuous corners
// applied to the background layer only (content never clipped), corners follow size changes, and a
// screenshot set for human review (uploaded as a CI artifact).
//
// Note: this is NOT pixel-baseline regression. Font rendering differs between machines, so committed
// baseline images would fail for reasons unrelated to bugs. The checks below are geometric instead.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import type { Page } from 'playwright'
import { DESKTOP, enterDemoAdmin, go, MOBILE, open, PAGES, pickScenario, SHOTS, useBrowser } from './helpers'

useBrowser()

const WIDTHS = [320, 360, 390, 430, 768, 1024, 1280, 1440]

async function overflow(page: Page) {
  return page.evaluate(() => {
    const w = document.documentElement.clientWidth
    const sw = document.scrollingElement?.scrollWidth ?? 0
    const offenders = [...document.querySelectorAll('body *')]
      .filter((el) => {
        const r = el.getBoundingClientRect()
        if (r.width === 0 || r.height === 0) return false
        if (el.closest('dialog:not([open])')) return false
        // children of a deliberate horizontal scroller (a table, a chip strip) may extend past the edge
        for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
          const ox = getComputedStyle(a).overflowX
          if (ox === 'auto' || ox === 'scroll') return false
        }
        return r.right > w + 1 || r.left < -1
      })
      .slice(0, 5)
      .map((el) => `${el.tagName.toLowerCase()}.${String((el as HTMLElement).className).split(' ')[0]} ${Math.round(el.getBoundingClientRect().right)}`)
    return { w, sw, offenders }
  })
}

test('任何寬度都不會出現橫向捲動（320–1440px，所有頁面與管理端）', async () => {
  const { page, close } = await open(MOBILE)
  try {
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 800 })
      for (const p of PAGES) {
        await go(page, p.hash)
        const o = await overflow(page)
        assert.ok(o.sw <= o.w + 1 && o.offenders.length === 0, `${width}px ${p.hash}: scrollWidth ${o.sw} > ${o.w} ${o.offenders.join(', ')}`)
      }
    }
    await enterDemoAdmin(page)
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 800 })
      for (const s of ['overview', 'events', 'reports', 'trips', 'announcements', 'schedule', 'audit', 'system']) {
        await go(page, `/admin/${s}`)
        const o = await overflow(page)
        assert.ok(o.sw <= o.w + 1 && o.offenders.length === 0, `${width}px /admin/${s}: scrollWidth ${o.sw} > ${o.w} ${o.offenders.join(', ')}`)
      }
    }
  } finally {
    await close()
  }
})

/** For every soft shadow, checks that no ancestor clips the area the blur paints into. */
async function clippedShadows(page: Page) {
  return page.evaluate(() => {
    const problems: string[] = []
    const extent = (shadow: string) => {
      // "rgba(...) 0px 8px 24px -6px, ..." -> furthest reach on each side
      let top = 0
      let right = 0
      let bottom = 0
      let left = 0
      for (const part of shadow.split(/,(?![^(]*\))/)) {
        if (/inset/.test(part)) continue
        const n = (part.replace(/rgba?\([^)]*\)|#[0-9a-f]+|[a-z-]+\([^)]*\)/gi, '').match(/-?[\d.]+px/g) ?? []).map(parseFloat)
        const [x = 0, y = 0, blur = 0, spread = 0] = n
        const reach = blur + spread
        top = Math.max(top, reach - y)
        bottom = Math.max(bottom, reach + y)
        left = Math.max(left, reach - x)
        right = Math.max(right, reach + x)
      }
      return { top, right, bottom, left }
    }
    for (const sh of document.querySelectorAll<HTMLElement>('.sf-shadow')) {
      const cs = getComputedStyle(sh)
      const filter = cs.filter.replace(/rgba?\([^)]*\)/g, '')
      const drops = Array.from(filter.matchAll(/drop-shadow\(([^)]*)\)/g), m => m[1])
      if (cs.boxShadow === 'none' && !drops.length) continue
      const r = sh.getBoundingClientRect()
      if (!r.width || !r.height) continue
      const e = extent(cs.boxShadow)
      for (const drop of drops) {
        const [x, y, sigma] = (drop.match(/-?[\d.]+px/g) ?? []).map(parseFloat)
        const spread = 2 * (sigma ?? 0)
        e.left += Math.max(0, spread - x)
        e.right += Math.max(0, spread + x)
        e.top += Math.max(0, spread - y)
        e.bottom += Math.max(0, spread + y)
      }
      // the part of the blur that is actually visible (alpha falls off; the outer ~40% is near zero)
      const need = { top: r.top - e.top * 0.6, right: r.right + e.right * 0.6, bottom: r.bottom + e.bottom * 0.6, left: r.left - e.left * 0.6 }
      for (let a = sh.parentElement?.parentElement; a && a !== document.body; a = a.parentElement) {
        const acs = getComputedStyle(a)
        const clips = acs.overflowX !== 'visible' || acs.overflowY !== 'visible' || acs.clipPath !== 'none' || /paint|strict|content/.test(acs.contain)
        if (!clips) continue
        const ar = a.getBoundingClientRect()
        const scrollsX = acs.overflowX === 'auto' || acs.overflowX === 'scroll'
        const scrollsY = acs.overflowY === 'auto' || acs.overflowY === 'scroll'
        const cut =
          (!scrollsY && need.top < ar.top - 0.5) ||
          (!scrollsY && need.bottom > ar.bottom + 0.5) ||
          (!scrollsX && need.left < ar.left - 0.5) ||
          (!scrollsX && need.right > ar.right + 0.5) ||
          (scrollsX && (need.left < ar.left - 0.5 || need.right > ar.right + 0.5) && a.scrollWidth <= a.clientWidth) ||
          (scrollsY && (need.top < ar.top - 0.5 || need.bottom > ar.bottom + 0.5) && a.scrollHeight <= a.clientHeight)
        if (cut) {
          const host = sh.parentElement as HTMLElement
          problems.push(`${host.className.split(' ').slice(0, 2).join('.')} shadow clipped by ${a.tagName.toLowerCase()}.${a.className.split(' ')[0]} (overflow ${acs.overflowX}/${acs.overflowY})`)
        }
      }
    }
    return [...new Set(problems)]
  })
}

test('陰影不會被裁切（手機與桌面，各頁面與對話框）', async () => {
  for (const opts of [MOBILE, DESKTOP]) {
    const { page, close } = await open(opts)
    try {
      for (const p of PAGES) {
        await go(page, p.hash)
        assert.deepEqual(await clippedShadows(page), [], `${opts === MOBILE ? '手機' : '桌面'} ${p.hash}`)
      }
      for (const s of ['校方確認延誤', '校方確認取消']) {
        await pickScenario(page, s)
        assert.deepEqual(await clippedShadows(page), [], s)
      }
      await go(page, '/')
      await page.getByRole('button', { name: /聯絡校方/ }).click()
      await page.getByRole('dialog').waitFor()
      assert.deepEqual(await clippedShadows(page), [], '對話框')
    } finally {
      await close()
    }
  }
})

test('陰影檢查本身有效：刻意裁切時會被抓到（反向對照）', async () => {
  const { page, close } = await open(MOBILE)
  try {
    await page.addStyleTag({ content: '.col-main { overflow: hidden !important; }' })
    const found = await clippedShadows(page)
    assert.ok(found.length > 0, '刻意加上 overflow: hidden 後應該偵測到陰影被裁切')
  } finally {
    await close()
  }
})

test('連續圓角只套用在背景層：內容與焦點框不會被裁切，並有一般圓角作為後備', async () => {
  const { page, close } = await open(MOBILE)
  try {
    const r = await page.evaluate(() => {
      const hosts = [...document.querySelectorAll<HTMLElement>('.sf, .btn')].filter((h) => h.getBoundingClientRect().width > 0)
      const out = { hosts: hosts.length, shaped: 0, hostClipped: [] as string[], noFallback: [] as string[] }
      for (const h of hosts) {
        const bg = h.querySelector(':scope > .sf-bg, :scope > .sf-shadow > .sf-bg') as HTMLElement | undefined
        if (!bg) continue
        const hcs = getComputedStyle(h)
        if (hcs.clipPath !== 'none' || hcs.overflow === 'hidden' || hcs.overflow === 'clip') out.hostClipped.push(h.className)
        if (bg.dataset.shaped) {
          out.shaped++
          if (!getComputedStyle(bg).clipPath.startsWith('path(')) out.noFallback.push(`${h.className}: shaped but no path`)
        } else if (parseFloat(getComputedStyle(bg).borderTopLeftRadius) <= 0) out.noFallback.push(h.className)
      }
      return out
    })
    assert.ok(r.hosts > 5, `找到 ${r.hosts} 個表面`)
    assert.ok(r.shaped > 5, `${r.shaped} 個表面套用了連續圓角`)
    assert.deepEqual(r.hostClipped, [], '容器本身不得被裁切（否則內容、焦點框、陰影會被切掉）')
    assert.deepEqual(r.noFallback, [])
  } finally {
    await close()
  }
})

test('不支援 clip-path: path() 時，背景仍以 C 型遮罩繪製', async () => {
  const { page, close } = await open(MOBILE)
  try {
    await page.close()
    const p2 = await (await page.context()).newPage()
    await p2.addInitScript(() => {
      const orig = CSS.supports.bind(CSS)
      CSS.supports = ((a: string, b?: string) => (/clip-path/.test(a) && b?.startsWith('path(') ? false : b === undefined ? orig(a) : orig(a, b))) as typeof CSS.supports
    })
    await p2.goto(page.url())
    await p2.locator('main h1').waitFor()
    const r = await p2.evaluate(() => {
      const bgs = [...document.querySelectorAll<HTMLElement>('.sf-bg')].filter((b) => b.getBoundingClientRect().width > 0)
      return { n: bgs.length, shaped: bgs.filter((b) => b.dataset.shaped).length, masked: bgs.filter(b => (getComputedStyle(b).maskImage + getComputedStyle(b).getPropertyValue('-webkit-mask-box-image-source')).includes('data:image/svg+xml') && getComputedStyle(b).borderTopLeftRadius === '0px').length }
    })
    assert.ok(r.n > 5)
    assert.equal(r.shaped, 0)
    assert.equal(r.masked, r.n, '每個背景層都使用同一條 C 型曲線')
  } finally {
    await close()
  }
})

test('元素尺寸改變時圓角路徑跟著更新（不會出現錯位或延遲的直角）', async () => {
  const { page, close } = await open(MOBILE)
  try {
    const measure = () =>
      page.evaluate(() => {
        const card = document.querySelector<HTMLElement>('.status-card')!
        const bg = card.querySelector(':scope > .sf-bg, :scope > .sf-shadow > .sf-bg') as HTMLElement
        const d = getComputedStyle(bg).clipPath.match(/path\("(.*)"\)/)?.[1] ?? ''
        const ns = 'http://www.w3.org/2000/svg'
        const svg = document.createElementNS(ns, 'svg')
        const p = document.createElementNS(ns, 'path')
        p.setAttribute('d', d)
        svg.appendChild(p)
        document.body.appendChild(svg)
        const b = p.getBBox()
        svg.remove()
        return { w: card.offsetWidth, h: card.offsetHeight, pw: b.x + b.width, ph: b.y + b.height, x: b.x, y: b.y }
      })
    for (const width of [390, 320, 768, 360]) {
      await page.setViewportSize({ width, height: 800 })
      // ResizeObserver runs before the next paint; two frames are enough for layout + observer
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
      const m = await measure()
      assert.ok(Math.abs(m.pw - m.w) < 0.6 && Math.abs(m.ph - m.h) < 0.6 && Math.abs(m.x) < 0.6 && Math.abs(m.y) < 0.6, `${width}px: path ${m.x},${m.y}–${m.pw}×${m.ph} vs box ${m.w}×${m.h}`)
    }
  } finally {
    await close()
  }
})

/** Full-page captures freeze sticky bars at the current scroll position: start from the top, no toasts. */
async function settle(page: Page) {
  for (const x of await page.getByRole('button', { name: '關閉通知' }).all()) await x.click()
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
}

test('畫面截圖（手機／桌面、淺色／深色、主要情境），供人工檢視', async () => {
  const shots: string[] = []
  for (const [dev, opts] of [
    ['mobile', MOBILE],
    ['desktop', DESKTOP],
  ] as const) {
    for (const scheme of ['light', 'dark'] as const) {
      const { page, close } = await open({ ...opts, colorScheme: scheme, reducedMotion: 'reduce' })
      try {
        for (const [name, hash] of [
          ['home', '/'],
          ['routes', '/routes/demo-am'],
          ['report', '/report'],
          ['notices', '/notices'],
          ['about', '/about'],
        ] as const) {
          await go(page, hash)
          await settle(page)
          const f = path.join(SHOTS, `${dev}-${scheme}-${name}.png`)
          await page.screenshot({ path: f, fullPage: true })
          shots.push(f)
        }
        for (const [name, scenario] of [
          ['delayed', '校方確認延誤'],
          ['cancelled', '校方確認取消'],
          ['offline', '網路突然中斷'],
        ] as const) {
          await pickScenario(page, scenario)
          await settle(page)
          const f = path.join(SHOTS, `${dev}-${scheme}-home-${name}.png`)
          await page.screenshot({ path: f, fullPage: true })
          shots.push(f)
        }
        await enterDemoAdmin(page)
        await go(page, '/admin/trips')
        await settle(page)
        const f = path.join(SHOTS, `${dev}-${scheme}-admin-trips.png`)
        await page.screenshot({ path: f, fullPage: true })
        shots.push(f)
      } finally {
        await close()
      }
    }
  }
  assert.equal(shots.length, 2 * 2 * 9)
})

test('站點欄位、徽章與小按鈕使用 C 型角，車況卡背景不再疊加 CSS 圓弧', async () => {
  const {page, close} = await open(MOBILE)
  try {
    for (const sel of ['.mode-chip', '.badge', '.chip', '.select select']) {
      const shape = await page.locator(sel).first().evaluate(el => {
        const css = getComputedStyle(el)
        return { radius: css.borderTopLeftRadius, mask: css.maskImage + css.getPropertyValue('-webkit-mask-box-image-source') }
      })
      assert.equal(shape.radius, '0px', sel)
      assert.match(shape.mask, /data:image\/svg\+xml/, sel)
    }
    assert.equal(await page.locator('.status-card > .sf-shadow > .sf-bg').evaluate(el => getComputedStyle(el).borderTopLeftRadius), '0px')
    const button = page.getByRole('button', {name:'重新取得車況'})
    await button.focus()
    await button.press('Enter')
    await page.getByText(/已重新取得資料，這個班次暫無新的車況/).waitFor()
  } finally {
    await close()
  }
})

test('segmented indicators stay inside the track throughout interrupted transitions', async () => {
  for (const [hash, label] of [
    ['/', '選擇路線'], ['/routes/demo-am', '選擇日期'],
    ['/notices', '通知類型'], ['/notices', '回報路線'],
  ]) {
    const { page, close } = await open(MOBILE, hash)
    try {
      const group = page.getByRole('group', { name: label, exact: true })
      for (const width of [320, 439, 1024]) {
        await page.setViewportSize({ width, height: 844 })
        const result = await group.evaluate(async el => {
          const buttons = el.querySelectorAll('button')
          const indicator = el.querySelector('.seg-ind')!
          let excursion = 0
          let misalignment = 0
          for (const [index, duration] of [[buttons.length - 1, 90], [0, 80], [buttons.length - 1, 550], [0, 550]]) {
            buttons[index].click()
            const start = performance.now()
            do {
              await new Promise(requestAnimationFrame)
              const rect = indicator.getBoundingClientRect()
              excursion = Math.max(excursion, buttons[0].getBoundingClientRect().left - rect.left,
                rect.right - buttons[buttons.length - 1].getBoundingClientRect().right)
            } while (performance.now() - start < duration)
            if (duration === 550) {
              const active = el.querySelector('button[aria-pressed="true"]')!.getBoundingClientRect()
              const rect = indicator.getBoundingClientRect()
              misalignment = Math.max(misalignment, Math.abs(rect.left - active.left), Math.abs(rect.right - active.right))
            }
          }
          return { excursion, misalignment }
        })
        assert.ok(result.excursion < 1 && result.misalignment < 1, label + ' ' + width + 'px ' + JSON.stringify(result))
      }
    } finally {
      await close()
    }
  }
})

test('公告編輯、預覽與短視窗捲動時，四角外側沒有亮線', async () => {
  const { page, close } = await open({ ...MOBILE, viewport: { width: 439, height: 796 }, deviceScaleFactor: 3, colorScheme: 'light' })
  try {
    await enterDemoAdmin(page)
    await go(page, '/admin/announcements')
    await page.getByRole('button', { name: '新增公告' }).click()
    const dialog = page.getByRole('dialog')
    const panel = dialog.locator('.dlg-panel')
    await page.addStyleTag({content: '.dlg::backdrop {background: #202020; backdrop-filter:none}'})
    for (const state of ['edit', 'short', 'preview']) {
      if (state === 'short') {
        await page.setViewportSize({width: 375, height: 485})
        assert.ok(await dialog.locator('.dlg-body').evaluate(el => {
          el.scrollTop = el.scrollHeight
          return el.scrollTop > 0
        }))
        assert.ok(await dialog.getByRole('button', {name: '取消'}).isVisible())
      }
      if (state === 'preview') {
        await dialog.getByLabel('標題', {exact: true}).fill('校車公告測試')
        await dialog.getByLabel('內容', {exact: true}).fill('本次公告用於確認手機上的預覽畫面。')
        const routes = dialog.getByRole('group', {name:'影響路線'}).getByRole('checkbox')
        const afternoon = dialog.getByRole('group', {name:'影響班次'}).getByRole('checkbox', {name:/放學/}).first()
        await routes.first().check()
        await routes.last().check()
        await afternoon.check()
        await routes.last().uncheck()
        await routes.last().check()
        assert.equal(await afternoon.isChecked(), false)
        await routes.last().uncheck()
        await dialog.getByRole('button', {name:'預覽並確認'}).click()
        await dialog.getByRole('heading', {name:'確認發布'}).waitFor()
      }
      await panel.locator(':scope > .sf-bg[data-shaped], :scope > .sf-shadow > .sf-bg[data-shaped]').waitFor()
      const shot = await panel.screenshot({animations: 'disabled'})
      const result = await page.evaluate(async data => {
        const img = new Image()
        img.src = 'data:image/png;base64,' + data
        await img.decode()
        const canvas = document.createElement('canvas')
        canvas.width = img.width
        canvas.height = img.height
        const ctx = canvas.getContext('2d')!
        ctx.drawImage(img, 0, 0)
        const pixels = ctx.getImageData(0, 0, img.width, img.height).data
        const red = (x:number, y:number) => pixels[(y * img.width + x) * 4]
        let brightest = 0
        for (let x = 0; x < 12; x++) for (let y = 0; y < 12; y++) {
          for (const i of [x,img.width-1-x]) for (const j of [y,img.height-1-y]) {
            brightest = Math.max(brightest, red(i,j))
          }
        }
        return { brightest, fill: red(Math.floor(img.width/2), 9) }
      }, shot.toString('base64'))
      assert.ok(result.brightest < 75 && result.fill > 210, state + JSON.stringify(result))
    }
    await dialog.getByRole('button', {name: '返回修改'}).click()
    assert.equal(await dialog.getByLabel('標題', {exact:true}).inputValue(), '校車公告測試')
  } finally {
    await close()
  }
})

test('各管理對話框的背景與陰影共用輪廓，重開撤銷視窗清除未送出的原因', async () => {
  const {page, close} = await open(MOBILE)
  try {
    await pickScenario(page, '公告發布錯誤後更正')
    await enterDemoAdmin(page)
    for (const [section, buttons] of [
      ['trips', ['更新狀態']], ['schedule', ['編輯', '複製班次']],
      ['announcements', ['新增公告', '更正', '撤銷', '撤銷']],
    ] as const) {
      await go(page, '/admin/' + section)
      for (const name of buttons) {
        await page.getByRole('button', {name, exact:true}).first().click()
        const dialog = page.getByRole('dialog')
        await dialog.locator('.dlg-panel > .sf-shadow > .sf-bg[data-shaped]').waitFor()
        assert.equal(await dialog.locator('.dlg-panel').evaluate(el => getComputedStyle(el, '::before').content), 'none')
        if (name === '撤銷') {
          const reason = dialog.getByRole('textbox')
          assert.equal(await reason.inputValue(), '')
          await reason.fill('測試取消後的草稿')
        }
        await page.keyboard.press('Escape')
        await dialog.waitFor({state: 'hidden'})
      }
    }
  } finally {
    await close()
  }
})
