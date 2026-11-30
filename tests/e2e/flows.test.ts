// Real-browser user flows against the built site (same base path as GitHub Pages).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { serveDist } from './server'
import { DEMO_LABEL, DESKTOP, enterDemoAdmin, env, follow, go, h1, MOBILE, open, PAGES, pickScenario, ready, useBrowser } from './helpers'

useBrowser()

test('首頁：展示模式標示清楚，無資料時顯示「車況尚未確認」', async () => {
  const { page, errors, close } = await open(MOBILE)
  try {
    assert.equal(await h1(page), '今天的校車')
    assert.equal((await page.locator('.demo-banner').innerText()).replace(/\s+/g, ''), `DEMO${DEMO_LABEL}`.replace(/\s+/g, ''))
    assert.equal(await page.locator('.mode-chip').innerText(), '展示模式')
    assert.equal(await page.locator('.status-title').first().innerText(), '車況尚未確認')
    assert.ok(await page.getByText('沒有人回報，也不代表一切正常').first().isVisible())
    assert.deepEqual(errors, [])
  } finally {
    await close()
  }
})

test('每個頁面都能直接開啟，重新整理後仍在同一頁（不會 404）', async () => {
  const { page, errors, close } = await open(DESKTOP)
  try {
    for (const p of PAGES) {
      const res = await page.goto(`${env.url}#${p.hash}`)
      assert.equal(res?.status() ?? 200, 200, p.hash)
      await ready(page)
      assert.match(await h1(page), p.title, p.hash)
      await page.reload()
      await ready(page)
      assert.match(await h1(page), p.title, `${p.hash} 重新整理後`)
    }
    await page.goto(`${env.url}#/does-not-exist`)
    await ready(page)
    assert.ok(await page.getByText('找不到這個頁面').isVisible())
    await follow(page, () => page.getByRole('link', { name: '回到首頁' }).click())
    await ready(page)
    assert.equal(await h1(page), '今天的校車')
    assert.deepEqual(errors, [])
  } finally {
    await close()
  }
})

test('主要導覽：手機底部分頁列與桌面頂部導覽都能切換頁面，並標示目前頁面', async () => {
  for (const opts of [MOBILE, DESKTOP]) {
    const { page, close } = await open(opts)
    try {
      const nav = page.locator(opts === MOBILE ? '.tabbar' : '.topnav')
      assert.ok(await nav.isVisible())
      await follow(page, () => nav.getByRole('link', { name: '路線' }).click())
      await ready(page)
      assert.equal(await h1(page), '路線')
      assert.equal(await nav.getByRole('link', { name: '路線' }).getAttribute('aria-current'), 'page')
      const focused = await page.evaluate(() => document.activeElement?.tagName)
      assert.equal(focused, 'H1', '換頁後焦點移到新頁面的標題')
    } finally {
      await close()
    }
  }
})

test('學生回報：從首頁一鍵帶入路線、站點與班次，送出後明確說明「不代表校方已確認」', async () => {
  const { page, errors, close } = await open(MOBILE)
  try {
    await follow(page, () => page.getByRole('link', { name: '回報校車未到' }).click())
    await ready(page)
    assert.equal(await h1(page), '回報校車狀況')
    assert.ok(await page.getByRole('heading', {name:'回報對象'}).isVisible())
    assert.ok(await page.getByText(/示範站 A｜上學班次・本站表定/).isVisible())
    const send = page.getByRole('button', { name: '送出回報' })
    assert.equal(await send.isEnabled(), true)
    assert.ok(await page.getByRole('button', {name:'更改問題類型'}).isVisible())
    await send.click()
    await page.getByRole('heading', { level: 1, name: '已收到你的回報' }).waitFor()
    assert.ok(await page.getByText('這不代表校方已確認延誤或停駛').isVisible())
    await follow(page, () => page.getByRole('link', { name: '回到首頁查看車況' }).click())
    await ready(page)
    await page.getByText(/近期收到 1 人回報/).first().waitFor()
    assert.equal(await page.locator('.status-title').first().innerText(), '車況尚未確認', '回報不會變成正式車況')
    // same place again within 10 minutes
    await follow(page, () => page.getByRole('link', { name: '回報校車未到' }).click())
    await ready(page)
    assert.ok(await page.getByText('已經有人回報相同情況').isVisible())
    await page.getByRole('button', { name: '我也遇到相同情況' }).click()
    await page.getByRole('heading', { level: 1, name: '你剛剛已經回報過' }).waitFor()
    assert.deepEqual(errors, [])
  } finally {
    await close()
  }
})

test('「我也遇到」：加入其他同學的回報，而不是新增重複資料', async () => {
  const { page, close } = await open(MOBILE)
  try {
    await pickScenario(page, '多位學生回報未見車')
    await page.getByLabel('我的站點').selectOption('stop-c')
    assert.ok(await page.getByText(/近期收到 4 人回報「尚未見到校車」，尚未經校方確認/).first().isVisible())
    await follow(page, () => page.getByRole('link', { name: '回報校車未到' }).click())
    await ready(page)
    await page.getByRole('button', { name: '我也遇到相同情況' }).click()
    await page.getByRole('heading', { level: 1, name: '已加入相同的回報' }).waitFor()
    await follow(page, () => page.getByRole('link', { name: '回到首頁查看車況' }).click())
    await ready(page)
    await page.getByText(/近期收到 5 人回報/).first().waitFor()
  } finally {
    await close()
  }
})

test('未登入時管理頁只顯示登入，不會露出管理資料', async () => {
  const { page, close } = await open(DESKTOP, '/admin/audit')
  try {
    assert.ok(await page.getByRole('button', { name: '以展示管理人員進入' }).isVisible())
    assert.equal(await page.locator('table').count(), 0)
    assert.ok(await page.getByText('展示模式沒有真正的登入與權限保護').isVisible(), '誠實說明展示模式沒有真正的權限保護')
  } finally {
    await close()
  }
})

test('校方確認延誤：管理端更新後，學生端立即顯示正式狀態與來源，並留下稽核紀錄', async () => {
  const { page, errors, close } = await open(DESKTOP)
  try {
    await enterDemoAdmin(page)
    await follow(page, () => page.getByRole('link', { name: '班次狀態' }).click())
    await ready(page)
    await page.locator('tr', { hasText: '上學' }).first().getByRole('button', { name: '更新狀態' }).click()
    const dlg = page.getByRole('dialog')
    await dlg.getByLabel('已確認延誤').check()
    await dlg.getByRole('button', { name: '下一步：確認' }).click()
    assert.ok(await dlg.getByText('學生端會顯示「新的到站時間尚未確認」').isVisible())
    await dlg.getByRole('button', { name: '確認更新' }).click()
    await page.getByText('班次狀態已更新').first().waitFor()
    await follow(page, () => page.locator('.topnav').getByRole('link', { name: '首頁' }).click())
    await ready(page)
    assert.equal(await page.locator('.status-title').first().innerText(), '校車已確認延誤')
    assert.ok(await page.getByText('新的到站時間尚未確認').first().isVisible())
    assert.ok(await page.getByText('校方確認').first().isVisible())
    await go(page, '/admin/audit')
    await page.locator('.mini-timeline').getByText(/班次狀態：.*已確認延誤/).first().waitFor()
    assert.ok(await page.locator('.mini-timeline').getByText('校方管理人員（展示）').first().isVisible())
    assert.deepEqual(errors, [])
  } finally {
    await close()
  }
})

test('取消班次需要原因與二次確認', async () => {
  const { page, close } = await open(DESKTOP)
  try {
    await enterDemoAdmin(page)
    await go(page, '/admin/trips')
    await page.locator('tr', { hasText: '上學' }).first().getByRole('button', { name: '更新狀態' }).click()
    const dlg = page.getByRole('dialog')
    await dlg.getByLabel('已確認取消').check()
    const next = dlg.getByRole('button', { name: '下一步：確認' })
    assert.equal(await next.isDisabled(), true, '沒有原因不能繼續')
    await dlg.getByLabel(/取消原因/).fill('車輛故障停駛')
    await next.click()
    const confirm = dlg.getByRole('button', { name: '確認取消這個班次' })
    assert.equal(await confirm.isDisabled(), true, '需要勾選確認')
    await dlg.getByLabel(/我已向調度人員確認/).check()
    await confirm.click()
    await page.getByText('班次狀態已更新').first().waitFor()
    await go(page, '/')
    assert.equal(await page.locator('.status-title').first().innerText(), '本班次已取消')
    assert.ok(await page.getByText(/不要搭乘陌生人的車輛/).first().isVisible())
  } finally {
    await close()
  }
})

test('網路中斷：顯示連線問題與最後更新時間，而不是「車沒來」；恢復後回到正常', async () => {
  const { page, close } = await open(MOBILE)
  try {
    await page.getByRole('button', { name: '切換情境' }).click()
    await page.getByRole('button', { name: '模擬網路中斷' }).click()
    await page.locator('.status-title', { hasText: '暫時無法取得最新資訊' }).first().waitFor()
    assert.ok(await page.getByText(/最後一次成功更新是/).first().isVisible())
    assert.equal(await page.locator('.conn-dot').innerText(), '離線')
    await page.getByRole('button', { name: '恢復模擬網路' }).click()
    await page.locator('.status-title', { hasText: '車況尚未確認' }).first().waitFor()
  } finally {
    await close()
  }
})

test('資料過期與隔天班次：不會把舊資料或表定時間當成現況', async () => {
  const { page, close } = await open(MOBILE)
  try {
    await pickScenario(page, '資料已過期')
    assert.equal(await page.locator('.status-title').first().innerText(), '目前資訊已過期')
    await pickScenario(page, '晚上查看隔天班次')
    assert.equal(await page.locator('.status-title').first().innerText(), '尚無即時車況')
    assert.ok(await page.getByText(/表定時間不代表實際車況/).first().isVisible())
  } finally {
    await close()
  }
})

test('公告更正：錯誤公告標示為已更正，更正公告連回原公告', async () => {
  const { page, close } = await open(MOBILE)
  try {
    await pickScenario(page, '公告發布錯誤後更正')
    await go(page, '/notices')
    assert.ok(await page.getByText('更正：延誤時間尚未確認（模擬公告）').first().isVisible())
    assert.ok(await page.getByText(/已更正/).first().isVisible())
  } finally {
    await close()
  }
})

test('歷史紀錄不捏造資料：沒有事件時顯示空狀態', async () => {
  const { page, close } = await open(MOBILE, '/history')
  try {
    assert.equal(await page.locator('.history-item').count(), 0)
    assert.ok(await page.getByText('還沒有任何異常紀錄').isVisible())
  } finally {
    await close()
  }
})

test('建置結果使用相對路徑：放在其他網址路徑（例如儲存庫改名後）也能正常載入', async () => {
  const other = await serveDist(undefined, '/school-bus-waiting/')
  const b = await chromium.launch()
  try {
    const page = await b.newPage()
    const failed: string[] = []
    page.on('requestfailed', (r) => failed.push(r.url()))
    page.on('response', (r) => r.status() >= 400 && failed.push(`${r.status()} ${r.url()}`))
    await page.goto(`${other.url}#/routes/demo-am`)
    await ready(page)
    assert.match(await h1(page), /草屯線・上學（示範）/)
    assert.ok(await page.evaluate(() => getComputedStyle(document.body).backgroundColor !== 'rgba(0, 0, 0, 0)'), 'CSS 已載入')
    assert.deepEqual(failed, [])
  } finally {
    await b.close()
    await other.close()
  }
})

test('切到其他通知分類保留未讀，展開只標記該則公告', async () => {
  const { page, close } = await open(MOBILE)
  try {
    await pickScenario(page, '公告發布錯誤後更正')
    await go(page, '/notices')
    const categories = page.getByRole('group', { name: '通知類型' })
    const count = await page.locator('.unread-wrap .unread').count()
    assert.ok(count >= 2)
    await categories.getByRole('button', { name: '學生回報' }).click()
    await page.waitForTimeout(2700)
    await categories.getByRole('button', { name: '校方公告' }).click()
    assert.equal(await page.locator('.unread-wrap .unread').count(), count)
    await page.getByRole('button', { name: '查看內容' }).first().click()
    assert.equal(await page.locator('.unread-wrap .unread').count(), count - 1)
  } finally {
    await close()
  }
})

test('查看明天班次的站點後，站點與返回路線都保留同一班次', async () => {
  const {page, close} = await open(MOBILE, '/routes/demo-am')
  try {
    await page.getByRole('button', {name:/明天/}).click()
    const station = page.locator('.tl-link').first()
    const url = await station.getAttribute('href')
    assert.ok(url && url.includes('trip='))
    const expected = new URLSearchParams(url.split('?')[1]).get('trip')
    await follow(page, () => station.click())
    const section = page.locator('.stop-route').first()
    await section.getByText(/明天 上學班次/).waitFor()
    assert.equal(await section.getByRole('link', {name:'回報校車未到'}).count(),0)
    await follow(page, () => section.getByRole('link', {name:'查看班次與停靠站'}).click())
    assert.equal(new URLSearchParams(page.url().split('?')[1]).get('trip'),expected)
    await page.reload()
    await page.locator('.status-meta').getByText(/明天 上學班次/).waitFor()
  } finally { await close() }
})
