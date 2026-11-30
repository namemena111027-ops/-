import { test } from 'node:test'
import assert from 'node:assert/strict'
import { continuousRect, cornerExtent } from '../../src/lib/corners'

type Pt = [number, number]

/** Walks the generated path and returns every on-curve and control point in absolute coordinates. */
function points(d: string): { pts: Pt[]; start: Pt; end: Pt } {
  const tokens = d.match(/[MLHVCAZ]|-?\d*\.?\d+(?:e-?\d+)?/g) ?? []
  let i = 0
  let cur: Pt = [0, 0]
  let start: Pt = [0, 0]
  const pts: Pt[] = []
  const num = () => Number(tokens[i++])
  while (i < tokens.length) {
    const cmd = tokens[i++]
    switch (cmd) {
      case 'M':
        cur = [num(), num()]
        start = cur
        pts.push(cur)
        break
      case 'L':
        cur = [num(), num()]
        pts.push(cur)
        break
      case 'H':
        cur = [num(), cur[1]]
        pts.push(cur)
        break
      case 'V':
        cur = [cur[0], num()]
        pts.push(cur)
        break
      case 'C': {
        const c1: Pt = [num(), num()]
        const c2: Pt = [num(), num()]
        cur = [num(), num()]
        pts.push(c1, c2, cur)
        break
      }
      case 'A': {
        num(), num(), num(), num(), num()
        cur = [num(), num()]
        pts.push(cur)
        break
      }
      case 'Z':
        break
      default:
        throw new Error(`unexpected token ${cmd}`)
    }
  }
  return { pts, start, end: cur }
}

const sizes: [number, number, number][] = [
  [320, 120, 22],
  [44, 44, 14],
  [44, 44, 40], // radius larger than half the side
  [600, 36, 18], // pill
  [12, 300, 8],
  [1, 1, 10],
]

test('連續圓角路徑永遠落在元素邊界內（不會裁出界或產生突出）', () => {
  for (const s of [0, 0.3, 0.6, 1]) {
    for (const [w, h, r] of sizes) {
      const { pts } = points(continuousRect(w, h, r, s))
      for (const [x, y] of pts) {
        assert.ok(x >= -0.005 && x <= w + 0.005 && y >= -0.005 && y <= h + 0.005, `${w}x${h} r${r} s${s}: (${x}, ${y})`)
      }
    }
  }
})

test('路徑只用絕對座標，每個角都精準接回下一條直邊，四角對稱', () => {
  for (const [w, h, r] of sizes) {
    const d = continuousRect(w, h, r)
    assert.doesNotMatch(d, /[a-z]/, '不使用會累積誤差的相對指令')
    const { start, end } = points(d)
    const p = cornerExtent(w, h, r)
    // the outline starts where the top-right corner begins and the last corner lands on the top edge; Z closes it
    assert.ok(Math.abs(start[0] - (w - p)) < 0.006 && Math.abs(start[1]) < 0.006, `${w}x${h} start ${start}`)
    assert.ok(Math.abs(end[0] - p) < 0.006 && Math.abs(end[1]) < 0.006, `${w}x${h} end ${end}`)
  }
  const { pts } = points(continuousRect(200, 100, 20))
  const xs = pts.map((q) => q[0])
  const ys = pts.map((q) => q[1])
  assert.ok(Math.abs(Math.min(...xs) - (200 - Math.max(...xs))) < 0.006)
  assert.ok(Math.abs(Math.min(...ys) - (100 - Math.max(...ys))) < 0.006)
})

test('平滑度越高，圓角延伸到直邊的距離越長；圓角永遠不超過短邊的一半', () => {
  assert.ok(Math.abs(cornerExtent(200, 100, 20, 0) - 20) < 1e-9)
  assert.ok(cornerExtent(200, 100, 20, 0.6) > cornerExtent(200, 100, 20, 0.3))
  assert.ok(Math.abs(cornerExtent(200, 100, 20, 0.6) - 32) < 1e-9)
  for (const [w, h, r] of sizes) assert.ok(cornerExtent(w, h, r, 1) <= Math.min(w, h) / 2 + 1e-9)
})

test('邊界情況：尺寸為 0 回傳空字串，半徑為 0 回傳直角矩形', () => {
  assert.equal(continuousRect(0, 10, 5), '')
  assert.equal(continuousRect(10, -1, 5), '')
  assert.equal(continuousRect(10, 20, 0), 'M0 0H10V20H0Z')
})

test('小尺寸也保留 C 型的雙段曲線，半徑飽和時四角不退化為圓弧', () => {
  for (const [w, h, r] of sizes) {
    const d = continuousRect(w, h, r)
    assert.equal(d.match(/C/g)?.length, 8)
    const {pts} = points(d)
    assert.equal(pts[1][1], 0)
    assert.equal(pts[2][1], 0)
    const extent = cornerExtent(w,h,r)
    assert.ok(Math.abs(pts[3][0] - (w - extent/4)) < .001)
    assert.ok(Math.abs(pts[3][1] - extent/4) < .001)
  }
})

test('C 型轉角的曲率從直邊連續升至對角線，避免中央凹谷', () => {
  const {pts} = points(continuousRect(200, 100, 20))
  const [[x0,y0],[x1,y1],[x2,y2],[x3,y3]] = pts
  let last = 0
  for (let i = 0; i <= 100; i++) {
    const t = i / 100, u = 1 - t
    const velocity = (a:number,b:number,c:number,d:number) => 3*(u*u*(b-a)+2*u*t*(c-b)+t*t*(d-c))
    const acceleration = (a:number,b:number,c:number,d:number) => 6*(u*(c-2*b+a)+t*(d-2*c+b))
    const vx = velocity(x0,x1,x2,x3), vy = velocity(y0,y1,y2,y3)
    const curvature = (vx*acceleration(y0,y1,y2,y3)-vy*acceleration(x0,x1,x2,x3))/Math.hypot(vx,vy)**3
    assert.ok(curvature >= last - 1e-8)
    last = curvature
  }
})

test('分數像素、狹長形及飽和半徑的四個角使用相同曲線，中央接點切線與曲率連續', () => {
  for (const [w,h,r] of [...sizes, [439.375, 796.625, 26], [86.5, 19.25, 24]]) {
    const {pts} = points(continuousRect(w,h,r))
    const unitTangent = (a:Pt,b:Pt) => {
      const dx = b[0]-a[0], dy = b[1]-a[1]
      const length = Math.hypot(dx,dy)
      return [dx/length, dy/length]
    }
    const cross = (a:Pt,b:Pt,c:Pt) => (b[0]-a[0])*(c[1]-b[1]) - (b[1]-a[1])*(c[0]-b[0])
    for (let i = 0; i < 4; i++) {
      const [a,b,c,mid,d,e,f] = pts.slice(i*7,i*7+7)
      assert.ok(Math.abs(cross(a,b,c)) < 0.00001)
      assert.ok(Math.abs(cross(d,e,f)) < 0.00001)
      const v = unitTangent(c,mid), u = unitTangent(mid,d)
      assert.ok(Math.hypot(v[0]-u[0], v[1]-u[1]) < 0.0001)
      const startCurvature = 2 * cross(mid,d,e) / (3*Math.hypot(d[0]-mid[0],d[1]-mid[1])**3)
      const endCurvature = 2 * cross(b,c,mid) / (3*Math.hypot(mid[0]-c[0],mid[1]-c[1])**3)
      assert.ok(Math.abs(startCurvature-endCurvature) < 0.0001)
    }
  }
})
