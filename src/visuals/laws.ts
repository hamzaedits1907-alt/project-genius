// Experiments. The model writes the laws, this runs them; nothing here knows what a pendulum is.
import { compile, type Vars } from './markup'

type F = (v: Vars) => number
type Kind = 'ball' | 'ring' | 'box' | 'line' | 'spring' | 'arrow' | 'trail' | 'text'
export type Shape = { kind: Kind; at: F[]; words: string; loop?: { name: string; from: F; to: F } }
export type Law = { starts: [string, F][]; rates: [string, F][]; made: [string, F][]; events: { test: F; sets: [string, F][] }[]; shapes: Shape[]; reads: { label: string; value: F; unit: string }[] }
const NEED: Record<Kind, number> = { ball: 3, ring: 3, box: 4, line: 4, spring: 4, arrow: 4, trail: 2, text: 2 }

/** Splits at commas that are not inside brackets. */
function parts(s: string): string[] {
  const out = ['']
  let deep = 0
  for (const c of s) {
    if (c === '(') deep++
    if (c === ')') deep--
    if (c === ',' && !deep) out.push('')
    else out[out.length - 1] += c
  }
  return out.map((p) => p.trim())
}

/** A line that cannot be read is left out; the rest still runs. */
export function readLab(body: string): Law {
  const law: Law = { starts: [], rates: [], made: [], events: [], shapes: [], reads: [] }
  const plain: [string, F][] = []
  const shape = (s: string, loop?: Shape['loop']) => {
    const m = s.match(/^(ball|ring|box|line|spring|arrow|trail|text)\s*[:(]?\s+?(.*)$/i) ?? s.match(/^(ball|ring|box|line|spring|arrow|trail|text)\b[:(]?(.*)$/i)
    if (!m) return
    const kind = m[1].toLowerCase() as Kind
    const p = parts(m[2])
    const n = kind === 'box' && p.length > 4 ? 5 : NEED[kind]
    const at = p.slice(0, n).map(compile)
    if (at.length >= NEED[kind]) law.shapes.push({ kind, at, words: p.slice(n).join(', ').replace(/^["']|["']$/g, ''), loop })
  }
  for (const raw of body.split('\n')) {
    const l = raw.replace(/(^|\s)(#|\/\/).*$/, '').trim().replace(/^[-*•]\s+/, '').replace(/[;,]$/, '')
    try {
      let m
      if (!l) continue
      if ((m = l.match(/^for\s+(\w+)\s*(?:=|in)\s*(.+?)\s*\.\.\s*([^:]+):\s*(.+)$/i))) shape(m[4], { name: m[1], from: compile(m[2]), to: compile(m[3]) })
      else if ((m = l.match(/^when\s+(.+?):\s*(.+)$/i))) law.events.push({ test: compile(m[1]), sets: m[2].split(/;\s*|,\s*(?=[\p{L}_]\w*\s*=)/u).map((s): [string, F] => { const [n, ...x] = s.split('='); return [n.trim(), compile(x.join('='))] }) })
      else if ((m = l.match(/^read\s+(.+)$/i))) { const [label, x, unit = ''] = m[1].split('|').map((s) => s.trim()); if (x) law.reads.push({ label, value: compile(x), unit }) }
      else if ((m = l.match(/^([\p{L}_][\p{L}\p{N}_]*)\s*['’′]\s*=\s*(.+)$/u))) law.rates.push([m[1], compile(m[2])])
      else if ((m = l.match(/^([\p{L}_][\p{L}\p{N}_]*)\s*=\s*(.+)$/u))) plain.push([m[1], compile(m[2])])
      else shape(l)
    } catch { /* left out */ }
  }
  const moves = new Set([...law.rates.map((r) => r[0]), ...law.events.flatMap((e) => e.sets.map((s) => s[0]))])
  for (const p of plain) (moves.has(p[0]) ? law.starts : law.made).push(p)
  for (const [n] of law.rates) if (!law.starts.some((s) => s[0] === n)) law.starts.push([n, () => 0])
  return law
}

export type Drawn = { kind: Kind; at: number[]; words: string; nr: number }

export class Run {
  state: Vars = {}
  t = 0
  constructor(public law: Law, public vars: Vars) { this.reset() }

  /** Everything there is, with what is worked out from it. Sums may stand in any order. */
  scope(state = this.state, t = this.t): Vars {
    const v: Vars = { t, ...this.vars, ...state }
    for (let pass = 0; pass < 3; pass++) {
      let missing = false
      for (const [n, f] of this.law.made) try { v[n] = f(v) } catch { missing = true }
      if (!missing) break
    }
    return v
  }
  reset() {
    this.t = 0
    this.state = {}
    for (const [n, f] of this.law.starts) { try { this.state[n] = f(this.scope()) } catch { this.state[n] = 0 } }
  }
  private slopes(s: Vars, t: number): Vars {
    const v = this.scope(s, t)
    const d: Vars = {}
    for (const [n, f] of this.law.rates) try { d[n] = f(v) } catch { d[n] = 0 }
    return d
  }
  /** Runge-Kutta, in small steps. `hold`: what a hand holds still. */
  step(dt: number, hold: ReadonlySet<string> = new Set()) {
    const n = Math.max(1, Math.ceil(dt / 0.004)), h = dt / n
    for (let k = 0; k < n; k++) {
      const s = this.state
      const add = (d: Vars, f: number) => { const o: Vars = { ...s }; for (const x in d) if (!hold.has(x)) o[x] = s[x] + d[x] * f; return o }
      const a = this.slopes(s, this.t), b = this.slopes(add(a, h / 2), this.t + h / 2), c = this.slopes(add(b, h / 2), this.t + h / 2), d = this.slopes(add(c, h), this.t + h)
      const mix: Vars = {}
      for (const x in a) mix[x] = (a[x] + 2 * b[x] + 2 * c[x] + d[x]) / 6
      const next = add(mix, h)
      if (Object.values(next).some((x) => !Number.isFinite(x) || Math.abs(x) > 1e9)) return this.reset()
      this.state = next
      this.t += h
      for (const e of this.law.events) {
        try {
          const v = this.scope()
          if (e.test(v)) for (const [x, f] of e.sets) if (x in this.state && !hold.has(x)) this.state[x] = f(v)
        } catch { /* a law that cannot be worked out does nothing */ }
      }
    }
  }
  shapes(): Drawn[] {
    const v = this.scope()
    const out: Drawn[] = []
    this.law.shapes.forEach((s) => {
      const one = (w: Vars) => { try { const at = s.at.map((f) => f(w)); if (at.every(Number.isFinite)) out.push({ kind: s.kind, at, words: s.words, nr: out.length }) } catch { /* not drawn */ } }
      if (!s.loop) return one(v)
      try { const to = s.loop.to(v); let k = 0; for (let i = s.loop.from(v); i <= to && k < 200; i++, k++) one({ ...v, [s.loop.name]: i }) } catch { /* not drawn */ }
    })
    return out
  }

  /** Brings shape nr to (x, y) by moving what its place depends on: for a pendulum the angle, for a stone x and y. */
  drag(nr: number, x: number, y: number): Set<string> {
    const place = () => { const s = this.shapes().find((q) => q.nr === nr); return s && [s.at[0], s.at[1]] }
    const names = Object.keys(this.state)
    const used = new Set<string>()
    // Levenberg-Marquardt: where the hand is out of reach it stays at the nearest place instead of jumping about.
    let soft = 1e-3
    for (let k = 0; k < 24 && soft < 1e6; k++) {
      const p = place()
      if (!p) break
      const ex = x - p[0], ey = y - p[1]
      const J: [string, number, number][] = []
      for (const n of names) {
        const old = this.state[n], e = 1e-4
        this.state[n] = old + e
        const q = place()
        this.state[n] = old
        if (q) { const dx = (q[0] - p[0]) / e, dy = (q[1] - p[1]) / e; if (Math.abs(dx) + Math.abs(dy) > 1e-6) J.push([n, dx, dy]) }
      }
      if (!J.length) break
      let A = 0, B = 0, C = 0
      for (const [, dx, dy] of J) { A += dx * dx; B += dx * dy; C += dy * dy }
      const lam = soft * (A + C); A += lam; C += lam
      const det = A * C - B * B || 1e-9, gx = (C * ex - B * ey) / det, gy = (A * ey - B * ex) / det
      const before = { ...this.state }
      for (const [n, dx, dy] of J) { used.add(n); this.state[n] += dx * gx + dy * gy }
      const q = place()
      if (q && Math.hypot(x - q[0], y - q[1]) < Math.hypot(ex, ey)) soft /= 5
      else { this.state = before; soft *= 8 }
    }
    // What is held has no speed.
    if (used.size) for (const [n, f] of this.law.rates) if (used.has(n)) for (const m of names) if (!used.has(m)) {
      const s = { ...this.state, [m]: this.state[m] + 1 }
      try { if (Math.abs(f(this.scope(s)) - f(this.scope())) > 1e-9) this.state[m] = 0 } catch { /* stays */ }
    }
    return used
  }
}

type Four = [number, number, number, number]
/** What the shapes take up. */
export function bounds(shapes: Drawn[], pad = 0): Four {
  const b: Four = [Infinity, Infinity, -Infinity, -Infinity]
  const put = (x: number, y: number, r: number) => { b[0] = Math.min(b[0], x - r); b[1] = Math.min(b[1], y - r); b[2] = Math.max(b[2], x + r); b[3] = Math.max(b[3], y + r) }
  for (const { kind, at: p } of shapes) {
    put(p[0], p[1], pad + (kind === 'ball' || kind === 'ring' ? Math.abs(p[2]) : kind === 'box' ? Math.max(Math.abs(p[2]), Math.abs(p[3])) / 2 : 0))
    if (kind === 'line' || kind === 'spring' || kind === 'arrow') put(p[2], p[3], pad)
  }
  return b
}

/** The part of the world that is seen at first: everything that happens in the first seconds. */
export function frame(law: Law, vars: Vars): Four {
  const run = new Run(law, vars)
  const first = bounds(run.shapes())
  if (!Number.isFinite(first[0])) return [-2, -2, 2, 2]
  // Something that flies off must not make everything else a dot.
  const size = Math.max(first[2] - first[0], first[3] - first[1], 1e-6)
  const b: Four = [...first]
  for (let k = 0; k < 160; k++) {
    run.step(0.05)
    const n = bounds(run.shapes())
    for (const i of [0, 1]) if (Number.isFinite(n[i])) b[i] = Math.max(Math.min(b[i], n[i]), first[i] - size * 8)
    for (const i of [2, 3]) if (Number.isFinite(n[i])) b[i] = Math.min(Math.max(b[i], n[i]), first[i] + size * 8)
  }
  const pad = Math.max(b[2] - b[0], b[3] - b[1]) * 0.1 || 1
  return [b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad]
}
