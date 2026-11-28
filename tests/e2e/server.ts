// Static server for the built site, mounted at the same base path as GitHub Pages.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import type { AddressInfo } from 'node:net'

// mirrors the real GitHub Pages path of this repository (https://namemena111027-ops.github.io/-/)
export const BASE = '/-/'
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json',
  '.png': 'image/png',
}

export async function serveDist(dir = path.resolve('dist'), base = BASE): Promise<{ url: string; close: () => Promise<void> }> {
  if (!fs.existsSync(path.join(dir, 'index.html'))) throw new Error(`dist not built: ${dir}`)
  const server = http.createServer((req, res) => {
    const u = new URL(req.url ?? '/', 'http://x')
    if (!u.pathname.startsWith(base)) {
      res.writeHead(404).end('not found')
      return
    }
    let rel = decodeURIComponent(u.pathname.slice(base.length)) || 'index.html'
    if (rel.endsWith('/')) rel += 'index.html'
    const file = path.join(dir, rel)
    if (!file.startsWith(dir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404).end('not found')
      return
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream' })
    fs.createReadStream(file).pipe(res)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
  const { port } = server.address() as AddressInfo
  return { url: `http://127.0.0.1:${port}${base}`, close: () => new Promise((r) => server.close(() => r())) }
}
