import { Pause, Play, RotateCcw } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { bounds, frame, readLab, Run, type Drawn } from './laws'
import { fmt, type Vars } from './markup'

/** An experiment on its stage. It runs, and what is on it can be grabbed. */
export function Lab({ title, body, vars }: { title?: string; body: string; vars: Vars }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const law = useMemo(() => readLab(body), [body])
  const [run] = useState(() => new Run(law, vars))
  const [first] = useState(() => frame(law, vars))
  const box = useRef(first)
  const [going, setGoing] = useState(() => !matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [reads, setReads] = useState<string[]>([])
  const held = useRef<{ nr: number; x: number; y: number; names: Set<string> } | null>(null)
  const trails = useRef(new Map<number, [number, number][]>())
  const view = useRef({ k: 1, ox: 0, oy: 0 })
  run.vars = vars
  const moving = law.rates.length > 0 || /\bt\b/.test(body)

  useEffect(() => {
    const c = canvas.current!, g = c.getContext('2d')!
    let raf = 0, last = 0, seen = true, told = 0
    const ink = getComputedStyle(c).color
    const size = () => {
      const w = c.clientWidth, h = c.clientHeight, d = devicePixelRatio
      c.width = w * d; c.height = h * d
      fit()
    }
    const fit = () => {
      const w = c.clientWidth, h = c.clientHeight
      const [x1, y1, x2, y2] = box.current
      const k = Math.min(w / (x2 - x1), h / (y2 - y1))
      view.current = { k, ox: w / 2 - (k * (x1 + x2)) / 2, oy: h / 2 + (k * (y1 + y2)) / 2 }
    }
    const paint = (shapes: Drawn[]) => {
      const { k, ox, oy } = view.current
      g.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0)
      g.clearRect(0, 0, c.clientWidth, c.clientHeight)
      g.fillStyle = g.strokeStyle = ink
      g.lineCap = g.lineJoin = 'round'
      const X = (x: number) => ox + x * k, Y = (y: number) => oy - y * k
      for (const s of shapes) {
        const p = s.at
        g.lineWidth = 5
        g.beginPath()
        if (s.kind === 'trail') {
          const tr = trails.current.get(s.nr) ?? []
          trails.current.set(s.nr, tr)
          if (going && !held.current) tr.push([p[0], p[1]])
          if (tr.length > 400) tr.shift()
          g.globalAlpha = 0.35; g.lineWidth = 3
          tr.forEach(([x, y], i) => (i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y))))
          g.stroke(); g.globalAlpha = 1
        } else if (s.kind === 'ball' || s.kind === 'ring') {
          g.arc(X(p[0]), Y(p[1]), Math.max(Math.abs(p[2]) * k, 2), 0, 7)
          if (s.kind === 'ball') g.fill(); else g.stroke()
        } else if (s.kind === 'box') {
          g.save(); g.translate(X(p[0]), Y(p[1])); g.rotate(-(p[4] ?? 0))
          const w = Math.abs(p[2]) * k, h = Math.abs(p[3]) * k
          g.roundRect(-w / 2, -h / 2, w, h, Math.min(8, w / 4, h / 4)); g.fill(); g.restore()
        } else if (s.kind === 'text') {
          g.font = "600 17px 'Onest Variable', sans-serif"; g.textAlign = 'center'; g.textBaseline = 'middle'
          g.fillText(s.words, X(p[0]), Y(p[1]))
        } else {
          const [x1, y1, x2, y2] = [X(p[0]), Y(p[1]), X(p[2]), Y(p[3])], a = Math.atan2(y2 - y1, x2 - x1), n = Math.hypot(x2 - x1, y2 - y1)
          g.moveTo(x1, y1)
          if (s.kind === 'spring') for (let i = 1; i < 24; i++) { const f = 0.1 + (i / 24) * 0.8, o = i < 2 || i > 22 ? 0 : i % 2 ? 11 : -11; g.lineTo(x1 + Math.cos(a) * n * f - Math.sin(a) * o, y1 + Math.sin(a) * n * f + Math.cos(a) * o) }
          g.lineTo(x2, y2)
          g.stroke()
          if (s.kind === 'arrow' && n > 6) { g.beginPath(); for (const e of [-0.5, 0, 0.5]) g.lineTo(x2 + (e ? -16 * Math.cos(a + e) : 4 * Math.cos(a)), y2 + (e ? -16 * Math.sin(a + e) : 4 * Math.sin(a))); g.closePath(); g.fill() }
        }
      }
    }
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop)
      if (!seen) return
      // Whatever leaves the stage makes it bigger, within reason; it never shrinks, so longer also looks longer.
      const b = box.current, room = Math.max(first[2] - first[0], first[3] - first[1])
      let grown = false
      box.current = bounds(run.shapes(), room * 0.06).map((x, i) => { const out = i < 2 ? x < b[i] : x > b[i], lim = i < 2 ? Math.max(x, first[i] - room) : Math.min(x, first[i] + room); if (!out || Math.abs(lim - b[i]) < room / 500) return b[i]; grown = true; return b[i] + (lim - b[i]) * 0.2 }) as typeof b
      if (grown) fit()
      const dt = Math.min((now - (last || now)) / 1000, 0.04)
      last = now
      const h = held.current
      if (h) h.names = run.drag(h.nr, h.x, h.y)
      else if (going) run.step(dt)
      paint(run.shapes())
      if (now - told > 150 && law.reads.length) {
        told = now
        const v = run.scope()
        setReads(law.reads.map((r) => { try { return fmt(r.value(v)) } catch { return '–' } }))
      }
    }
    size()
    const ro = new ResizeObserver(size), io = new IntersectionObserver((e) => { seen = e[0].isIntersecting; last = 0 })
    ro.observe(c); io.observe(c)
    raf = requestAnimationFrame(loop)
    return () => { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect() }
  }, [law, first, run, going])

  const world = (e: PointerEvent) => { const r = canvas.current!.getBoundingClientRect(), { k, ox, oy } = view.current; return { x: (e.clientX - r.left - ox) / k, y: (oy - (e.clientY - r.top)) / k } }
  const near = (e: PointerEvent) => {
    const { x, y } = world(e), k = view.current.k
    return run.shapes().filter((s) => s.kind === 'ball' || s.kind === 'box' || s.kind === 'ring').map((s) => ({ s, d: Math.hypot(s.at[0] - x, s.at[1] - y) - Math.max(Math.abs(s.at[2]), Math.abs(s.kind === 'box' ? s.at[3] : 0)) })).filter((o) => o.d * k < 26).sort((a, b) => a.d - b.d)[0]?.s
  }
  const down = (e: PointerEvent) => {
    const s = near(e)
    if (!s) return
    e.currentTarget.setPointerCapture(e.pointerId)
    held.current = { nr: s.nr, ...world(e), names: new Set() }
    trails.current.clear()
  }
  const move = (e: PointerEvent) => {
    if (held.current) Object.assign(held.current, world(e))
    else canvas.current!.style.cursor = near(e) ? 'grab' : ''
  }
  const reset = () => { run.reset(); trails.current.clear() }

  if (!law.shapes.length) return null
  return (
    <figure className="ui-lab">
      <canvas ref={canvas} role="img" aria-label={title || 'Deney'} onPointerDown={down} onPointerMove={move} onPointerUp={() => { held.current = null }} onPointerCancel={() => { held.current = null }} />
      <figcaption>
        <strong>{title}</strong>
        {law.reads.map((r, i) => <span key={i}>{r.label} <b>{reads[i]}{r.unit ? ` ${r.unit}` : ''}</b></span>)}
        {moving && <button aria-label={going ? 'Durdur' : 'Oynat'} onClick={() => setGoing(!going)}>{going ? <Pause size={17} /> : <Play size={17} />}</button>}
        <button aria-label="Baştan başlat" onClick={reset}><RotateCcw size={17} /></button>
      </figcaption>
    </figure>
  )
}
