import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Mark } from '../host'
import { placeWords, type Rect } from './artist'

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches
/** Slightly uneven, like a hand: the same mark always wobbles the same way. */
const wobble = (seed: number) => Math.sin(seed * 12.9898) * 2

/** Marks over the screen, drawn one after another with a moving pen of light. */
export function Ink({ marks, width, height, onDone }: { marks: Mark[]; width: number; height: number; onDone?: () => void }) {
  const root = useRef<HTMLDivElement>(null)
  const [notes, setNotes] = useState<Rect[]>()
  const done = useRef(onDone)
  done.current = onDone
  const boxes = marks.map((m) => {
    const [l, t, r, b] = [m.at[0] * width, m.at[1] * height, m.at[2] * width, m.at[3] * height].map((v) => v / 1000)
    return { x: l - 6, y: t - 6, w: Math.max(r - l, 16) + 12, h: Math.max(b - t, 16) + 12 }
  })

  useLayoutEffect(() => {
    const els = [...root.current!.querySelectorAll<HTMLElement>('.note')]
    const named = marks.map((m, i) => (m.text ? i : -1)).filter((i) => i >= 0)
    const placed = placeWords(named.map((i) => ({ x: boxes[i].x + boxes[i].w / 2, y: boxes[i].y + boxes[i].h + 34 })), els.map((e) => ({ w: e.offsetWidth, h: e.offsetHeight })), width, height, boxes)
    const all: Rect[] = []
    named.forEach((i, k) => (all[i] = placed[k]))
    setNotes(all)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [marks, width, height])

  const path = (m: Mark, i: number) => {
    const { x, y, w, h } = boxes[i]
    if (m.style === 'underline') return `M${x} ${y + h + wobble(i)}Q${x + w / 2} ${y + h + 6} ${x + w} ${y + h - wobble(i)}`
    const r = Math.min(12, w / 2, h / 2), k = wobble(i + 1)
    return `M${x + r} ${y + k}L${x + w - r} ${y}Q${x + w} ${y} ${x + w} ${y + r}L${x + w + k} ${y + h - r}Q${x + w} ${y + h} ${x + w - r} ${y + h}L${x + r} ${y + h - k}Q${x} ${y + h} ${x} ${y + h - r}L${x} ${y + r}Q${x} ${y} ${x + r} ${y}`
  }
  /** From the label to the nearest edge of its thing. */
  const lead = (m: Mark, i: number) => {
    const n = notes?.[i]
    if (!n) return ''
    const b = boxes[i]
    const [cx, cy] = [n.x + n.w / 2, n.y + n.h / 2]
    const [ex, ey] = [Math.min(Math.max(cx, b.x), b.x + b.w), Math.min(Math.max(cy, b.y), b.y + b.h)]
    const [sx, sy] = [Math.min(Math.max(ex, n.x), n.x + n.w), Math.min(Math.max(ey, n.y), n.y + n.h)]
    const L = Math.hypot(ex - sx, ey - sy)
    if (L < (m.style === 'arrow' ? 12 : 44)) return ''
    const a = Math.atan2(ey - sy, ex - sx), bend = Math.min(L * 0.12, 22)
    const q = [(sx + ex) / 2 - Math.sin(a) * bend, (sy + ey) / 2 + Math.cos(a) * bend], at = Math.atan2(ey - q[1], ex - q[0])
    const tip = (o: number) => `${ex - 18 * Math.cos(at + o)} ${ey - 18 * Math.sin(at + o)}`
    return `M${sx} ${sy}Q${q[0]} ${q[1]} ${ex} ${ey}M${tip(0.5)}L${ex} ${ey}L${tip(-0.5)}`
  }

  useEffect(() => {
    if (!notes) return
    const el = root.current!
    const pen = el.querySelector<SVGCircleElement>('.pen')!
    const groups = [...el.querySelectorAll<SVGGElement>('g[data-i]')]
    const finish = () => { pen.style.opacity = '0'; el.querySelectorAll('.note').forEach((n) => n.classList.add('on')); done.current?.() }
    if (reduced()) return finish()
    const lines = groups.flatMap((g) => [...g.querySelectorAll<SVGPathElement>('.ink-line')])
    const reveal = (p: SVGPathElement, L: number, left: number) => {
      for (const q of [p, p.previousElementSibling as SVGPathElement]) Object.assign(q.style, { strokeDasharray: `${L} ${L}`, strokeDashoffset: `${left}`, visibility: left >= L ? 'hidden' : 'visible' })
    }
    const length = lines.map((p) => p.getTotalLength())
    lines.forEach((p, i) => reveal(p, length[i], length[i]))
    let at = 0, started = 0
    let frame = requestAnimationFrame(function step(now) {
      const p = lines[at]
      if (!p) return finish()
      started ||= now
      const L = length[at], t = Math.min((now - started) / Math.min(Math.max(L, 200), 750), 1)
      const ease = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2
      reveal(p, L, L * (1 - ease))
      const c = p.getPointAtLength(L * ease)
      pen.setAttribute('cx', `${c.x}`)
      pen.setAttribute('cy', `${c.y}`)
      pen.style.opacity = '1'
      if (t === 1) { el.querySelector(`.note[data-n='${p.parentElement!.dataset.i}']`)?.classList.add('on'); at++; started = 0 }
      frame = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(frame)
  }, [notes])

  const spots = boxes.filter((_, i) => marks[i].style === 'spotlight')
  return (
    <div className="ink" ref={root} style={{ width, height }}>
      <svg width={width} height={height} aria-hidden>
        {spots.length > 0 && (
          <>
            <mask id="ink-spot"><rect width={width} height={height} fill="#fff" />{spots.map((b, i) => <rect key={i} {...{ x: b.x, y: b.y, width: b.w, height: b.h }} rx={10} fill="#000" />)}</mask>
            <rect width={width} height={height} fill="#000" opacity={0.55} mask="url(#ink-spot)" />
          </>
        )}
        {notes && marks.map((m, i) => {
          const l = lead(m, i)
          return <g key={i} data-i={i}><path className="ink-edge" d={path(m, i)} /><path className="ink-line" d={path(m, i)} />{l && <><path className="ink-edge" d={l} /><path className="ink-line" d={l} /></>}</g>
        })}
        <circle className="pen" r={7} />
      </svg>
      {marks.map((m, i) => m.text && <div key={i} data-n={i} className="note" style={{ left: notes?.[i]?.x ?? 0, top: notes?.[i]?.y ?? 0 }}>{m.nr && <b>{m.nr}</b>}{m.text}</div>)}
    </div>
  )
}
