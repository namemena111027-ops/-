// A symmetric pair of cubics for one quarter-turn. The first three control
// points lie on the straight edge, giving zero curvature at the join.
// Reflection about the diagonal keeps tangent and curvature equal at the midpoint.
const n = (v: number) => String(Number(v.toFixed(6)))
const incoming = [[0.135, 0], [0.5, 0], [0.75, 0.25]]
const outgoing = [[1, 0.5], [1, 0.865], [1, 1]]

export function cornerExtent(w: number, h: number, radius: number, smoothing = 0.6) {
  return Math.max(0, Math.min(w / 2, h / 2, radius * (1 + smoothing)))
}

export function continuousRect(w: number, h: number, radius: number, smoothing = 0.6): string {
  if (w <= 0 || h <= 0) return ''
  const e = cornerExtent(w, h, radius, smoothing)
  if (!e) return `M0 0H${n(w)}V${n(h)}H0Z`
  const point = (x: number, y: number) => n(x) + ' ' + n(y)
  const corner = (map: (x: number, y: number) => string) =>
    [incoming, outgoing].map(segment => 'C' + segment.map(([x,y]) => map(x*e,y*e)).join(' ')).join('')
  return 'M' + point(w-e,0) + corner((x,y) => point(w-e+x,y)) +
    'L' + point(w,h-e) + corner((x,y) => point(w-y,h-e+x)) +
    'L' + point(e,h) + corner((x,y) => point(e-x,h-y)) +
    'L' + point(0,e) + corner((x,y) => point(y,e-x)) + 'Z'
}

export function pathClipSupported(): boolean {
  return typeof CSS !== 'undefined' && CSS.supports('clip-path', 'path("M0 0H1V1Z")')
}

// Transparent corner cutouts for CSS-painted controls. They scale with the
// control's own box, including during transitions, without observing the DOM.
export function installCornerMasks(root: HTMLElement) {
  const outline = continuousRect(96, 96, 32, 0)
  const filled = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96"><path d="${outline}"/></svg>`
  root.style.setProperty('--c-outline', `url("data:image/svg+xml,${encodeURIComponent(filled)}")`)
  const profile = [incoming, outgoing].map(segment =>
    'C' + segment.map(([x,y]) => n(x*100) + ' ' + n(y*100)).join(' ')).join('')
  for (const [index, name] of ['tr','br','bl','tl'].entries()) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="none"><path transform="rotate(${index*90} 50 50)" d="M0 0${profile}V0Z"/></svg>`
    root.style.setProperty('--cut-' + name, `url("data:image/svg+xml,${encodeURIComponent(svg)}")`)
  }
}

// Nine-slice strokes keep straight portions straight on wide buttons. The
// centre stays transparent, so native inputs and select arrows remain visible.
export function installCornerRings(root: HTMLElement) {
  const styles = getComputedStyle(root)
  const checkbox = continuousRect(20, 20, 4)
  for (const checked of [false, true]) {
    const edge = styles.getPropertyValue(checked ? '--brand' : '--mu').trim()
    const tick = checked ? '<path d="m5.5 11 3.5 3.5 7-7" fill="none" stroke="white" stroke-width="2"/>' : ''
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 22 22"><path transform="translate(1 1)" d="${checkbox}" fill="${checked ? edge : 'none'}" stroke="${edge}" stroke-width="2"/>${tick}</svg>`
    root.style.setProperty(checked ? '--box-checked' : '--box-empty', `url("data:image/svg+xml,${encodeURIComponent(svg)}")`)
  }
  for (const [name, width] of [['focus', 3], ['brand', 2]] as const) {
    const color = styles.getPropertyValue('--' + name).trim()
    const d = continuousRect(60-width, 60-width, 18/1.6)
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 60" width="60" height="60"><path transform="translate(${width/2} ${width/2})" d="${d}" fill="none" stroke="${color}" stroke-width="${width}"/></svg>`
    root.style.setProperty('--ring-' + name, `url("data:image/svg+xml,${encodeURIComponent(svg)}")`)
  }
}
