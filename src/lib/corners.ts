// Continuous ("C-type") rounded rectangles.
// Each corner is: a cubic easing into a circular arc, then a cubic easing out — curvature rises and falls
// smoothly instead of jumping at the tangent point the way a plain border-radius arc does.
// `smoothing` 0 gives an ordinary circular corner; 0.6 is close to iOS app-icon corners.

const rad = (deg: number) => (deg * Math.PI) / 180
const n = (v: number) => (Math.abs(v) < 1e-6 ? '0' : v.toFixed(2).replace(/\.?0+$/, ''))

interface Corner {
  a: number
  b: number
  c: number
  d: number
  p: number
  arc: number
  r: number
}

function corner(radius: number, smoothing: number, budget: number): Corner {
  const r = Math.max(0, Math.min(radius, budget))
  if (r === 0) return { a: 0, b: 0, c: 0, d: 0, p: 0, arc: 0, r: 0 }
  let s = Math.max(0, Math.min(1, smoothing))
  let p = (1 + s) * r
  if (p > budget) {
    // not enough straight edge for the full transition: reduce smoothing so the corner still fits
    s = Math.max(0, budget / r - 1)
    p = budget
  }
  const arcMeasure = 90 * (1 - s)
  const arc = Math.sin(rad(arcMeasure / 2)) * r * Math.SQRT2
  const alpha = (90 - arcMeasure) / 2
  const p3p4 = r * Math.tan(rad(alpha / 2))
  const beta = 45 * s
  const c = p3p4 * Math.cos(rad(beta))
  const d = c * Math.tan(rad(beta))
  const b = Math.max(0, (p - arc - c - d) / 3)
  return { a: 2 * b, b, c, d, p, arc, r }
}

/**
 * SVG path for a w×h rectangle with continuous corners; usable in clip-path: path(...) or an <svg>.
 * Coordinates are absolute and rounded independently, so rounding error never accumulates along the
 * outline and the shape always stays inside its box (no hairline poking past an edge).
 */
export function continuousRect(w: number, h: number, radius: number, smoothing = 0.6): string {
  if (w <= 0 || h <= 0) return ''
  const k = corner(radius, smoothing, Math.min(w, h) / 2)
  const { a, b, c, d, p, arc, r } = k
  if (r === 0) return `M0 0H${n(w)}V${n(h)}H0Z`
  const ab = a + b
  const abc = a + b + c
  const bc = b + c
  let x = w - p
  let y = 0
  const out: string[] = [`M${n(x)} ${n(y)}`]
  const cub = (x1: number, y1: number, x2: number, y2: number, x3: number, y3: number) => {
    out.push(`C${n(x + x1)} ${n(y + y1)} ${n(x + x2)} ${n(y + y2)} ${n(x + x3)} ${n(y + y3)}`)
    x += x3
    y += y3
  }
  const arcBy = (dx: number, dy: number) => {
    out.push(`A${n(r)} ${n(r)} 0 0 1 ${n(x + dx)} ${n(y + dy)}`)
    x += dx
    y += dy
  }
  const line = (nx: number, ny: number) => {
    out.push(`L${n(nx)} ${n(ny)}`)
    x = nx
    y = ny
  }
  // top-right
  cub(a, 0, ab, 0, abc, d)
  arcBy(arc, arc)
  cub(d, c, d, bc, d, abc)
  line(w, h - p)
  // bottom-right
  cub(0, a, 0, ab, -d, abc)
  arcBy(-arc, arc)
  cub(-c, d, -bc, d, -abc, d)
  line(p, h)
  // bottom-left
  cub(-a, 0, -ab, 0, -abc, -d)
  arcBy(-arc, -arc)
  cub(-d, -c, -d, -bc, -d, -abc)
  line(0, p)
  // top-left
  cub(0, -a, 0, -ab, d, -abc)
  arcBy(arc, -arc)
  cub(c, -d, bc, -d, abc, -d)
  out.push('Z')
  return out.join('')
}

/** Extent of a corner along each edge (where the straight edge begins). */
export function cornerExtent(w: number, h: number, radius: number, smoothing = 0.6): number {
  return corner(radius, smoothing, Math.min(w, h) / 2).p
}

let supported: boolean | null = null
export function pathClipSupported(): boolean {
  if (supported === null) {
    supported = typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('clip-path', 'path("M0 0H1V1Z")')
  }
  return supported
}
