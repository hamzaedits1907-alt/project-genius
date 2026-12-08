import { useMemo } from 'react'
import { placeWords, type Rect } from './artist'
import { build, type P } from './geometry'

const W = 760, H = 460
const ACCENT = 'var(--accent)'

export function GeometryFigure({ title, steps }: { title?: string; steps: string[] }) {
  const made = useMemo(() => {
    try {
      const f = build(steps)
      const pts: P[] = [...Object.values(f.points), ...(f.axes ? [[0, 0] as P] : [])]
      for (const i of f.items) {
        if (i.kind === 'line') pts.push(i.a, i.b)
        if (i.kind === 'area') pts.push(...i.points)
        if (i.kind === 'circle') pts.push([i.at[0] - i.r, i.at[1] - i.r], [i.at[0] + i.r, i.at[1] + i.r])
      }
      const [xs, ys] = [pts.map((p) => p[0]), pts.map((p) => p[1])]
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
      const k = Math.min((W - 170) / Math.max(x1 - x0, 1e-6), (H - 150) / Math.max(y1 - y0, 1e-6), 200)
      const S = (p: P): P => [W / 2 + (p[0] - (x0 + x1) / 2) * k, H / 2 - (p[1] - (y0 + y1) / 2) * k]
      return { f, k, S }
    } catch {
      return null
    }
  }, [steps])
  if (!made) return <p className="did bad">Şekil kurulamadı.</p>
  const { f, k, S } = made

  // Names and measures share one placement, so none of them cover each other.
  const labels: { at: P; text: string; cls: string }[] = []
  const busy: Rect[] = []
  const mids = Object.values(f.points).map(S)
  const centre: P = [mids.reduce((s, p) => s + p[0], 0) / mids.length, mids.reduce((s, p) => s + p[1], 0) / mids.length]
  const thin = { stroke: 'var(--soft)', strokeWidth: 1.5, fill: 'none' }
  const shapes = f.items.map((i, n) => {
    switch (i.kind) {
      case 'area': return <polygon key={n} points={i.points.map((p) => S(p).join()).join(' ')} fill={ACCENT} opacity={0.13} />
      case 'line': {
        const [a, b] = [S(i.a), S(i.b)]
        // Words keep off lines: a chain of small boxes along each one.
        const m = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 12)
        for (let q = 0; q <= m; q++) busy.push({ x: a[0] + ((b[0] - a[0]) * q) / m - 2, y: a[1] + ((b[1] - a[1]) * q) / m - 2, w: 4, h: 4 })
        return <line key={n} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={i.color ? ACCENT : 'var(--text)'} strokeWidth={i.dash ? 2 : 2.75} strokeDasharray={i.dash ? '7 6' : undefined} strokeLinecap="round" markerEnd={i.arrow ? 'url(#geo-head)' : undefined} />
      }
      case 'circle': { const c = S(i.at); return <circle key={n} cx={c[0]} cy={c[1]} r={i.r * k} fill="none" stroke="var(--blue)" strokeWidth={2.75} /> }
      case 'angle': {
        const c = S(i.at)
        const at = (r: number, t: number): P => [c[0] + r * Math.cos(t), c[1] - r * Math.sin(t)]
        if (i.right) {
          const [p, q, r] = [at(18, i.from), at(25.5, i.from + i.sweep / 2), at(18, i.from + i.sweep)]
          return <path key={n} d={`M${p}L${q}L${r}`} stroke={ACCENT} strokeWidth={2} fill="none" />
        }
        const [p, q] = [at(30, i.from), at(30, i.from + i.sweep)]
        labels.push({ at: at(54, i.from + i.sweep / 2), text: i.text, cls: 'geo-hot' })
        return <path key={n} d={`M${c}L${p}A30 30 0 0 ${i.sweep > 0 ? 0 : 1} ${q}Z`} fill={ACCENT} fillOpacity={0.25} stroke={ACCENT} strokeWidth={2} />
      }
      case 'dim': {
        const [a, b] = [S(i.a), S(i.b)]
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
        const o: P = [((b[1] - a[1]) / L) * -30 * i.side, ((b[0] - a[0]) / L) * 30 * i.side].map((v) => -v) as P
        const [p, q]: P[] = [[a[0] + o[0], a[1] + o[1]], [b[0] + o[0], b[1] + o[1]]]
        labels.push({ at: [(p[0] + q[0]) / 2 + o[0] * 0.5, (p[1] + q[1]) / 2 + o[1] * 0.5], text: i.text, cls: '' })
        return <g key={n} style={thin}><path d={`M${a}L${p}M${b}L${q}`} opacity={0.5} /><line x1={p[0]} y1={p[1]} x2={q[0]} y2={q[1]} markerStart="url(#geo-dim)" markerEnd="url(#geo-dim)" /></g>
      }
      case 'tick': {
        const c = S(i.at)
        return <path key={n} stroke={ACCENT} strokeWidth={2.5} d={Array.from({ length: i.n }, (_, j) => { const s = (j - (i.n - 1) / 2) * 6, u: P = [Math.cos(i.dir), -Math.sin(i.dir)]; const m: P = [c[0] + u[0] * s, c[1] + u[1] * s]; return `M${m[0] + u[1] * 8} ${m[1] - u[0] * 8}L${m[0] - u[1] * 8} ${m[1] + u[0] * 8}` }).join('')} />
      }
      case 'dot': {
        const c = S(i.at)
        const d: P = [c[0] - centre[0], c[1] - centre[1]], L = Math.hypot(...d) || 1
        labels.push({ at: [c[0] + (d[0] / L) * 18, c[1] + (d[1] / L) * 18], text: i.name, cls: 'geo-name' })
        return null
      }
      case 'word': labels.push({ at: S(i.at), text: i.text, cls: '' }); return null
    }
  })
  const places = placeWords(labels.map((l) => ({ x: l.at[0], y: l.at[1] })), labels.map((l) => ({ w: l.text.length * 9 + 8, h: 20 })), W, H, busy)
  const o = S([0, 0])
  return (
    <figure className="visual">
      <figcaption><span>{title}</span></figcaption>
      <svg className="geo" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title ?? 'Geometri'}: ${labels.map((l) => l.text).join(', ')}`}>
        <defs>
          <marker id="geo-head" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0L10 5L0 10z" fill={ACCENT} /></marker>
          <marker id="geo-dim" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M1 1L9 5L1 9" fill="none" stroke="var(--soft)" strokeWidth={1.5} /></marker>
        </defs>
        {f.axes && <g stroke="var(--muted)" strokeWidth={1.5}><line x1={0} x2={W} y1={o[1]} y2={o[1]} /><line y1={0} y2={H} x1={o[0]} x2={o[0]} /></g>}
        {shapes}
        {Object.entries(f.points).map(([n, p]) => <circle key={n} cx={S(p)[0]} cy={S(p)[1]} r={4.5} fill="var(--text)" />)}
        {labels.map((l, i) => <text key={i} className={l.cls} x={places[i].x + places[i].w / 2} y={places[i].y + 15} textAnchor="middle">{l.text}</text>)}
      </svg>
    </figure>
  )
}
