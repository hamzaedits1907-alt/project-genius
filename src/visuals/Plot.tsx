import { useMemo, useState } from 'react'
import { evaluate } from './expression'

const W = 720, H = 400
const COLORS = ['var(--accent)', 'var(--blue)', 'var(--green)', '#ffb02e']
const nf = (n: number) => (Number.isFinite(n) ? String(Number(n.toPrecision(4))).replace('.', ',') : 'tanımsız')

function ticks(a: number, b: number) {
  const raw = (b - a) / 6
  const pow = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 5, 10].map((k) => k * pow).find((s) => s >= raw)!
  const out: number[] = []
  for (let v = Math.ceil(a / step) * step; v <= b + step / 1e6; v += step) out.push(Number(v.toPrecision(10)))
  return out
}

export type Param = { name: string; min: number; max: number; start: number }
type Props = { expressions: string[]; from?: number; to?: number; params?: Param[]; area?: number[]; tangentAt?: number; points?: { x: number; y: number; text?: string }[] }

/** The area between a curve and the x axis, by Simpson's rule. */
export function integral(f: (x: number) => number, a: number, b: number, n = 400) {
  let s = f(a) + f(b)
  for (let i = 1; i < n; i++) s += f(a + ((b - a) * i) / n) * (i % 2 ? 4 : 2)
  return (s * (b - a)) / n / 3
}

export function Plot(p: Props) {
  const params = useMemo(() => (Array.isArray(p.params) ? p.params : []).filter((q) => /^[a-df-wyz]$/i.test(q?.name) && q.max > q.min).slice(0, 4), [p.params])
  const [v, setV] = useState<Record<string, number>>(() => Object.fromEntries(params.map((q) => [q.name, Number.isFinite(+q.start) ? +q.start : (q.min + q.max) / 2])))
  const [range, setRange] = useState(() => (Number(p.to) > Number(p.from) ? [Number(p.from), Number(p.to)] : [-10, 10]))
  const [at, setAt] = useState<number | null>(null)
  const [a, b] = range
  const fns = useMemo(() => p.expressions.slice(0, 4).map((text) => {
    try { const f = evaluate(String(text), params.map((q) => q.name)); return { text: String(text), f: (x: number) => f(x, v) } } catch (e) { return { text: (e as Error).message, f: null } }
  }), [p.expressions, params, v])
  // The height is fixed by the first view of each range, so moving a slider visibly moves the curve.
  const [lo, hi] = useMemo(() => {
    const ys = fns.flatMap((c) => (c.f ? Array.from({ length: 361 }, (_, i) => c.f!(a + ((b - a) * i) / 360)) : [])).filter(Number.isFinite).sort((x, y) => x - y)
    // Cut off the extreme 2% so a pole such as 1/x does not flatten everything else.
    let l = ys[Math.floor(ys.length * 0.02)] ?? -1, h = ys[Math.ceil(ys.length * 0.98) - 1] ?? 1
    for (const q of p.points ?? []) if (Number.isFinite(q.y)) { l = Math.min(l, q.y); h = Math.max(h, q.y) }
    if (h - l < 1e-9) [l, h] = [l - 1, h + 1]
    const pad = (h - l) * 0.12
    return [l - pad, h + pad]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a, b, p.expressions])
  const X = (x: number) => ((x - a) / (b - a)) * W
  const Y = (y: number) => H - ((y - lo) / (hi - lo)) * H
  const path = (f: (x: number) => number, from = a, to = b) => {
    let d = '', up = true
    for (let i = 0; i <= 720; i++) {
      const x = from + ((to - from) * i) / 720, y = f(x)
      const off = !Number.isFinite(y) || y > hi + (hi - lo) || y < lo - (hi - lo)
      if (!off) d += `${up ? 'M' : 'L'}${X(x).toFixed(1)} ${Y(y).toFixed(1)}`
      up = off
    }
    return d
  }
  const main = fns[0]?.f
  const area = main && p.area?.length === 2 && p.area.every((n) => Number.isFinite(+n)) ? p.area.map(Number) : null
  const tan = main && p.tangentAt != null && Number.isFinite(+p.tangentAt) ? +p.tangentAt : null
  const slope = tan != null ? (main!(tan + 1e-4) - main!(tan - 1e-4)) / 2e-4 : 0
  const zoom = (k: number) => { const m = (a + b) / 2, r = ((b - a) / 2) * k; setRange([m - r, m + r]) }
  return (
    <figure className="visual">
      <figcaption>
        <span className="legends">{fns.map((c, i) => <span key={i} className="legend"><i style={{ background: COLORS[i] }} />{c.text}</span>)}</span>
        <button aria-label="Yakınlaş" onClick={() => zoom(0.6)}>+</button><button aria-label="Uzaklaş" onClick={() => zoom(1 / 0.6)}>−</button>
      </figcaption>
      <svg className="plot" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Grafik: ${p.expressions.join(', ')}`} onPointerLeave={() => setAt(null)}
        onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setAt(a + ((e.clientX - r.left) / r.width) * (b - a)) }}>
        {ticks(a, b).map((t) => <g key={'x' + t}><line className={t === 0 ? 'axis' : 'grid'} x1={X(t)} x2={X(t)} y1={0} y2={H} /><text x={X(t) + 5} y={H - 8}>{t}</text></g>)}
        {ticks(lo, hi).map((t) => <g key={'y' + t}><line className={t === 0 ? 'axis' : 'grid'} y1={Y(t)} y2={Y(t)} x1={0} x2={W} /><text x={8} y={Y(t) - 5}>{t}</text></g>)}
        {area && <path style={{ fill: COLORS[0], opacity: 0.25 }} d={`${path(main!, area[0], area[1])}L${X(area[1])} ${Y(0)}L${X(area[0])} ${Y(0)}Z`} />}
        {fns.map((c, i) => c.f && <path key={i} d={path(c.f)} style={{ stroke: COLORS[i] }} />)}
        {tan != null && <><path d={path((x) => main!(tan) + slope * (x - tan))} style={{ stroke: 'var(--text)', strokeWidth: 2, strokeDasharray: '7 6' }} /><circle cx={X(tan)} cy={Y(main!(tan))} r={6} fill="var(--text)" /></>}
        {(p.points ?? []).filter((q) => Number.isFinite(q?.x) && Number.isFinite(q.y)).map((q, i) => <g key={i}><circle cx={X(q.x)} cy={Y(q.y)} r={6} fill="var(--text)" /><text className="strong" x={Math.min(X(q.x) + 11, W - 90)} y={Y(q.y) - 9}>{q.text ?? `(${nf(q.x)}; ${nf(q.y)})`}</text></g>)}
        {at != null && <><line className="axis" x1={X(at)} x2={X(at)} y1={0} y2={H} />{fns.map((c, i) => c.f && Number.isFinite(c.f(at)) && <circle key={i} cx={X(at)} cy={Y(c.f(at))} r={5} style={{ fill: COLORS[i] }} />)}</>}
      </svg>
      <p className="readout">{at != null ? `x = ${nf(at)}   ${fns.filter((c) => c.f).map((c) => `y = ${nf(c.f!(at))}`).join('   ')}` : [area && `Boyalı alan ${nf(integral(main!, area[0], area[1]))}`, tan != null && `x = ${nf(tan)} noktasında eğim ${nf(slope)}`].filter(Boolean).join(' · ')}</p>
      {params.length > 0 && <div className="sliders">{params.map((q) => <label key={q.name}><span>{q.name}<b>{nf(v[q.name])}</b></span><input type="range" min={q.min} max={q.max} step={(q.max - q.min) / 200} value={v[q.name]} onChange={(e) => setV({ ...v, [q.name]: +e.target.value })} /></label>)}</div>}
    </figure>
  )
}
