import {
  createElement,
  forwardRef,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type HTMLAttributes,
  type ReactNode,
  type Ref,
} from 'react'
import { continuousRect, pathClipSupported } from '../lib/corners'
import { IconAlert, IconCheck, IconInfo, IconQuestion, IconWifiOff, IconX } from './icons'
import type { DisplayKind } from '../lib/status'

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

/** Applies a continuous-corner outline to `bgRef` (a background layer), tracking the host's size. */
export function useContinuousCorners(hostRef: { current: HTMLElement | null }, bgRef: { current: HTMLElement | null }, radius: number, smoothing = 0.6) {
  useLayoutEffect(() => {
    const host = hostRef.current
    const bg = bgRef.current
    if (!host || !bg || !pathClipSupported()) return
    let last = ''
    const draw = (w: number, h: number) => {
      const d = continuousRect(w, h, radius, smoothing)
      if (d && d !== last) {
        last = d
        bg.style.clipPath = `path("${d}")`
        bg.dataset.shaped = 'true'
      }
    }
    draw(host.offsetWidth, host.offsetHeight)
    const ro = new ResizeObserver((entries) => {
      for (const e of entries) {
        const b = e.borderBoxSize?.[0]
        draw(b ? b.inlineSize : host.offsetWidth, b ? b.blockSize : host.offsetHeight)
      }
    })
    ro.observe(host)
    return () => ro.disconnect()
  }, [hostRef, bgRef, radius, smoothing])
}

type SurfaceTag = 'div' | 'section' | 'article' | 'li' | 'header' | 'aside' | 'form'

interface SurfaceProps extends HTMLAttributes<HTMLElement> {
  as?: SurfaceTag
  radius?: number
  elevated?: boolean
  tone?: string
}

/**
 * Card / panel with continuous corners. The outline is drawn on a background layer *behind* the content,
 * so content is never clipped and no per-frame mask is needed when the card changes size.
 * The soft shadow is a separate layer outside the outline (a blur never needs to be clipped).
 */
export const Surface = forwardRef(function Surface({ as = 'div', radius = 22, elevated, tone, className, style, children, ...rest }: SurfaceProps, ref: Ref<HTMLElement>) {
  const host = useRef<HTMLElement | null>(null)
  const bg = useRef<HTMLSpanElement | null>(null)
  useContinuousCorners(host, bg, radius)
  const setRef = (el: HTMLElement | null) => {
    host.current = el
    if (typeof ref === 'function') ref(el)
    else if (ref) (ref as { current: HTMLElement | null }).current = el
  }
  return createElement(
    as,
    { ref: setRef, className: cx('sf', elevated && 'sf-elev', tone && `tone-${tone}`, className), style: { '--r': `${radius}px`, ...style } as CSSProperties, ...rest },
    elevated ? <span className="sf-shadow" aria-hidden="true" /> : null,
    <span className="sf-bg" ref={bg} aria-hidden="true" />,
    children,
  )
})

type BtnVariant = 'primary' | 'secondary' | 'plain' | 'danger' | 'quiet'

export const Button = forwardRef(function Button(
  { variant = 'secondary', size = 'md', block, className, children, type = 'button', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: 'sm' | 'md' | 'lg'; block?: boolean },
  ref: Ref<HTMLButtonElement>,
) {
  const host = useRef<HTMLButtonElement | null>(null)
  const bg = useRef<HTMLSpanElement | null>(null)
  const radius = size === 'lg' ? 18 : size === 'sm' ? 12 : 15
  useContinuousCorners(host, bg, radius)
  return (
    <button
      ref={(el) => {
        host.current = el
        if (typeof ref === 'function') ref(el)
        else if (ref) (ref as { current: HTMLButtonElement | null }).current = el
      }}
      type={type}
      className={cx('btn', `btn-${variant}`, `btn-${size}`, block && 'btn-block', className)}
      style={{ '--r': `${radius}px` } as CSSProperties}
      {...rest}
    >
      <span className="sf-bg" ref={bg} aria-hidden="true" />
      <span className="btn-label">{children}</span>
    </button>
  )
})

export function LinkButton({ href, variant = 'secondary', size = 'md', block, children, className }: { href: string; variant?: BtnVariant; size?: 'sm' | 'md' | 'lg'; block?: boolean; children: ReactNode; className?: string }) {
  const host = useRef<HTMLAnchorElement | null>(null)
  const bg = useRef<HTMLSpanElement | null>(null)
  const radius = size === 'lg' ? 18 : size === 'sm' ? 12 : 15
  useContinuousCorners(host, bg, radius)
  return (
    <a ref={host} href={href} className={cx('btn', `btn-${variant}`, `btn-${size}`, block && 'btn-block', className)} style={{ '--r': `${radius}px` } as CSSProperties}>
      <span className="sf-bg" ref={bg} aria-hidden="true" />
      <span className="btn-label">{children}</span>
    </a>
  )
}

/** Segmented control: a group of toggle buttons with a sliding continuous-corner indicator. */
export function Segmented<T extends string>({ label, value, options, onChange, size = 'md' }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; size?: 'sm' | 'md' }) {
  const wrap = useRef<HTMLDivElement | null>(null)
  const wrapBg = useRef<HTMLSpanElement | null>(null)
  const ind = useRef<HTMLSpanElement | null>(null)
  const indBg = useRef<HTMLSpanElement | null>(null)
  const [box, setBox] = useState<{ x: number; w: number } | null>(null)
  useContinuousCorners(wrap, wrapBg, size === 'sm' ? 12 : 14)
  useContinuousCorners(ind, indBg, size === 'sm' ? 9 : 11)
  useLayoutEffect(() => {
    const measure = () => {
      const el = wrap.current?.querySelector<HTMLButtonElement>(`button[data-value="${CSS.escape(value)}"]`)
      if (el) setBox({ x: el.offsetLeft, w: el.offsetWidth })
    }
    measure()
    const ro = new ResizeObserver(measure)
    if (wrap.current) ro.observe(wrap.current)
    return () => ro.disconnect()
  }, [value, options.length])
  return (
    <div ref={wrap} className={cx('seg', `seg-${size}`)} role="group" aria-label={label} style={{ '--r': size === 'sm' ? '12px' : '14px' } as CSSProperties}>
      <span className="sf-bg" ref={wrapBg} aria-hidden="true" />
      <span ref={ind} className="seg-ind" aria-hidden="true" style={box ? { transform: `translateX(${box.x}px)`, width: box.w } : { opacity: 0 }}>
        <span className="sf-bg" ref={indBg} />
      </span>
      {options.map((o) => (
        <button key={o.value} type="button" data-value={o.value} aria-pressed={o.value === value} className={cx(o.value === value && 'on')} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

const KIND_ICON: Record<DisplayKind, (p: { size?: number }) => ReactNode> = {
  unconfirmed: IconQuestion,
  on_time: IconCheck,
  delayed: IconAlert,
  cancelled: IconX,
  stale: IconInfo,
  offline: IconWifiOff,
  completed: IconCheck,
  no_service: IconInfo,
  upcoming: IconInfo,
}

export function StatusBadge({ kind, text, size = 'md' }: { kind: DisplayKind; text: string; size?: 'sm' | 'md' }) {
  const I = KIND_ICON[kind]
  return (
    <span className={cx('badge', `badge-${kind}`, size === 'sm' && 'badge-sm')}>
      <I size={size === 'sm' ? 14 : 16} />
      {text}
    </span>
  )
}

export function SourceChip({ official, label }: { official: boolean; label: string }) {
  return <span className={cx('chip', official ? 'chip-official' : 'chip-unofficial')}>{official ? `來源：${label}` : label}</span>
}

export function EmptyState({ title, body, action }: { title: string; body?: string; action?: ReactNode }) {
  return (
    <Surface className="state state-empty" radius={20}>
      <IconInfo size={22} />
      <p className="state-title">{title}</p>
      {body && <p className="state-body">{body}</p>}
      {action}
    </Surface>
  )
}

export function ErrorState({ title, body, onRetry }: { title: string; body?: string; onRetry?: () => void }) {
  return (
    <Surface className="state state-error" radius={20} role="alert">
      <IconWifiOff size={22} />
      <p className="state-title">{title}</p>
      {body && <p className="state-body">{body}</p>}
      {onRetry && (
        <Button size="sm" onClick={onRetry}>
          重新整理
        </Button>
      )}
    </Surface>
  )
}

export function LoadingState({ label = '正在載入最新資訊…' }: { label?: string }) {
  return (
    <Surface className="state state-loading" radius={20} aria-busy="true">
      <span className="spinner" aria-hidden="true" />
      <p className="state-title" role="status">
        {label}
      </p>
    </Surface>
  )
}

/** Modal dialog on top of the native <dialog>: focus trap, Esc to close, focus returned to the opener. */
export function Dialog({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement | null>(null)
  const opener = useRef<Element | null>(null)
  const titleId = useId()
  const panel = useRef<HTMLDivElement | null>(null)
  const panelBg = useRef<HTMLSpanElement | null>(null)
  useContinuousCorners(panel, panelBg, 26)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) {
      opener.current = document.activeElement
      d.showModal()
    } else if (!open && d.open) {
      d.close()
      if (opener.current instanceof HTMLElement) opener.current.focus()
    }
  }, [open])
  return (
    <dialog
      ref={ref}
      className={cx('dlg', wide && 'dlg-wide')}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose()
      }}
    >
      <div className="dlg-panel" ref={panel} style={{ '--r': '26px' } as CSSProperties}>
        <span className="sf-bg" ref={panelBg} aria-hidden="true" />
        <h2 id={titleId} className="dlg-title">
          {title}
        </h2>
        <div className="dlg-body">{children}</div>
        {footer && <div className="dlg-foot">{footer}</div>}
      </div>
    </dialog>
  )
}

export function Field({ label, hint, error, children, id }: { label: string; hint?: string; error?: string | null; children: (id: string, describedBy: string | undefined) => ReactNode; id?: string }) {
  const auto = useId()
  const fid = id ?? auto
  const hintId = hint ? `${fid}-hint` : undefined
  const errId = error ? `${fid}-err` : undefined
  return (
    <div className={cx('field', error && 'field-error')}>
      <label htmlFor={fid}>{label}</label>
      {children(fid, [hintId, errId].filter(Boolean).join(' ') || undefined)}
      {hint && (
        <p className="field-hint" id={hintId}>
          {hint}
        </p>
      )}
      {error && (
        <p className="field-err" id={errId} role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

/** Animates a container's height when its content changes (FLIP). Text never blurs; it only fades briefly. */
export function useAutoHeight<T extends HTMLElement>(dep: unknown) {
  const ref = useRef<T | null>(null)
  const prev = useRef<number | null>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const to = el.offsetHeight
    const from = prev.current
    prev.current = to
    if (from == null || from === to) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || typeof el.animate !== 'function') return
    // clip only while animating, so focus rings are never cut off afterwards
    const prevOverflow = el.style.overflow
    el.style.overflow = 'hidden'
    const anim = el.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: 420, easing: 'cubic-bezier(.22,1,.36,1)' })
    const restore = () => {
      el.style.overflow = prevOverflow
    }
    anim.onfinish = restore
    anim.oncancel = restore
  }, [dep])
  return ref
}
