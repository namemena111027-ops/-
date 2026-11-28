import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { readJSON, remove, writeJSON } from '../../src/lib/storage'
import { installStorage } from '../fixtures'

test('瀏覽器儲存空間不存在時，讀取回傳預設值、寫入不會出錯', () => {
  assert.deepEqual(readJSON('x', { a: 1 }), { a: 1 })
  assert.doesNotThrow(() => writeJSON('x', 1))
  assert.doesNotThrow(() => remove('x'))
})

test('儲存空間被封鎖（存取會丟出例外）時仍可運作', () => {
  const prev = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() {
      throw new Error('SecurityError')
    },
  })
  try {
    assert.equal(readJSON('k', 'fallback'), 'fallback')
    assert.doesNotThrow(() => writeJSON('k', 'v'))
  } finally {
    if (prev) Object.defineProperty(globalThis, 'localStorage', prev)
    else delete (globalThis as Record<string, unknown>).localStorage
  }
})

test('資料損毀時回傳預設值', () => {
  const s = installStorage()
  try {
    s.local.setItem('bad', '{not json')
    assert.equal(readJSON('bad', 7), 7)
    writeJSON('ok', { n: 1 })
    assert.deepEqual(readJSON('ok', null), { n: 1 })
    writeJSON('sess', 2, 'session')
    assert.equal(s.session.getItem('sess'), '2')
  } finally {
    s.restore()
  }
})

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]))
}

test('前端程式碼不含高權限金鑰或其名稱', () => {
  const files = [...walk('src'), 'index.html', 'vite.config.ts', ...walk('public')]
  const bad = /service_role|SERVICE_ROLE|sb_secret_|SUPABASE_SECRET|eyJhbGciOi/
  for (const f of files) assert.doesNotMatch(fs.readFileSync(f, 'utf8'), bad, f)
})

test('前端只讀取 VITE_ 開頭的公開設定', () => {
  const env = new Set<string>()
  for (const f of walk('src')) for (const m of fs.readFileSync(f, 'utf8').matchAll(/\bVITE_[A-Z_]+/g)) env.add(m[0])
  assert.deepEqual([...env].sort(), ['VITE_DATA_MODE', 'VITE_SUPABASE_PUBLISHABLE_KEY', 'VITE_SUPABASE_URL'])
})

test('工作流程設定不含明文金鑰', () => {
  for (const f of walk('.github')) {
    const s = fs.readFileSync(f, 'utf8')
    assert.doesNotMatch(s, /eyJhbGciOi|sb_secret_|sb_publishable_/, f)
  }
})
