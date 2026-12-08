import { useEffect, useRef, useState } from 'react'

type Values = Record<string, number>
type Ctx = CanvasRenderingContext2D
type Sim = {
  title: string
  inputs: Record<string, [label: string, min: number, max: number, start: number, unit: string]>
  start: (v: Values) => number[]
  /** One physics step of dt seconds. */
  step: (s: number[], v: Values, dt: number) => number[]
  draw: (c: Ctx, s: number[], v: Values, trail: number[][]) => void
  read: (s: number[], v: Values) => string
  /** A quantity worth a graph over time. */
  track?: (s: number[], v: Values) => number
}

const W = 720, H = 380
const INK = '#f3f1ec', HOT = '#ff5b2e', DIM = '#4a4844'
const dot = (c: Ctx, x: number, y: number, r: number, color = HOT) => { c.fillStyle = color; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill() }
const line = (c: Ctx, pts: number[][], color = INK, w = 3) => { c.strokeStyle = color; c.lineWidth = w; c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke() }
const label = (c: Ctx, text: string, x: number, y: number, color = INK) => { c.fillStyle = color; c.font = '500 14px "Onest Variable", sans-serif'; c.fillText(text, Math.min(Math.max(x, 8), W - 8 - c.measureText(text).width), Math.min(Math.max(y, 18), H - 8)) }
const arrow = (c: Ctx, a: number[], b: number[], color = INK, text = '') => {
  const t = Math.atan2(b[1] - a[1], b[0] - a[0])
  line(c, [a, b], color, 3)
  line(c, [0.45, 0, -0.45].map((o, i) => (i === 1 ? b : [b[0] - 13 * Math.cos(t + o), b[1] - 13 * Math.sin(t + o)])), color, 3)
  if (text) label(c, text, b[0] + 10 * Math.cos(t) + (Math.cos(t) < -0.3 ? -70 : 4), b[1] + 16 * Math.sin(t) + 5, color)
}
const rad = Math.PI / 180

const SIMS: Record<string, Sim> = {
  projectile: {
    title: 'Eğik atış',
    inputs: { speed: ['Hız', 1, 60, 25, 'm/s'], angle: ['Açı', 5, 85, 45, '°'], gravity: ['Yerçekimi', 1, 25, 9.81, 'm/s²'] },
    start: (v) => [0, 0, v.speed * Math.cos(v.angle * rad), v.speed * Math.sin(v.angle * rad)],
    step: ([x, y, vx, vy], v, dt) => {
      const ny = y + vy * dt - (v.gravity * dt * dt) / 2
      return ny < 0 ? [x, 0, 0, 0] : [x + vx * dt, ny, vx, vy - v.gravity * dt]
    },
    draw: (c, [x, y], v, trail) => {
      const range = (v.speed ** 2 * Math.sin(2 * v.angle * rad)) / v.gravity
      const top = (v.speed * Math.sin(v.angle * rad)) ** 2 / (2 * v.gravity)
      const k = Math.min((W - 100) / range, (H - 90) / top)
      const P = (a: number, b: number) => [50 + a * k, H - 40 - b * k]
      line(c, [[0, H - 32], [W, H - 32]], DIM, 2)
      line(c, trail.map(([a, b]) => P(a, b)), HOT, 3)
      dot(c, ...(P(x, y) as [number, number]), 9, INK)
    },
    read: ([x, y], v) => `${x.toFixed(1)} m ileride, ${y.toFixed(1)} m yüksekte · menzil ${((v.speed ** 2 * Math.sin(2 * v.angle * rad)) / v.gravity).toFixed(1)} m`,
    track: ([, y]) => y,
  },
  pendulum: {
    title: 'Sarkaç',
    inputs: { length: ['Uzunluk', 0.3, 5, 2, 'm'], angle: ['Başlangıç açısı', 5, 170, 40, '°'], gravity: ['Yerçekimi', 1, 25, 9.81, 'm/s²'], damping: ['Sürtünme', 0, 1, 0.05, ''] },
    start: (v) => [v.angle * rad, 0],
    step: ([a, w], v, dt) => { const nw = w + (-(v.gravity / v.length) * Math.sin(a) - v.damping * w) * dt; return [a + nw * dt, nw] },
    draw: (c, [a], v) => {
      const L = 70 + v.length * 48, o = [W / 2, Math.max(30, H / 2 - L * 0.75)]
      const e = [o[0] + L * Math.sin(a) * 0.75, o[1] + L * Math.cos(a) * 0.75]
      line(c, [[W / 2 - 60, o[1]], [W / 2 + 60, o[1]]], DIM, 4)
      line(c, [o, e])
      dot(c, e[0], e[1], 20)
    },
    read: ([a], v) => `açı ${(a / rad).toFixed(0)}° · küçük salınımda periyot ${(2 * Math.PI * Math.sqrt(v.length / v.gravity)).toFixed(2)} s`,
    track: ([a]) => a,
  },
  spring: {
    title: 'Yay ve kütle',
    inputs: { mass: ['Kütle', 0.2, 10, 1, 'kg'], stiffness: ['Yay sertliği', 1, 100, 20, 'N/m'], damping: ['Sürtünme', 0, 5, 0.3, ''], stretch: ['Çekme', 0.1, 2, 1, 'm'] },
    start: (v) => [v.stretch, 0],
    step: ([x, u], v, dt) => { const nu = u + ((-v.stiffness * x - v.damping * u) / v.mass) * dt; return [x + nu * dt, nu] },
    draw: (c, [x], v) => {
      const end = W / 2 + x * 120, r = 18 + v.mass * 3
      line(c, [[60, H / 2 - 80], [60, H / 2 + 80]], DIM, 4)
      line(c, [[W / 2, H / 2 + 100], [W / 2, H / 2 + 120]], DIM, 2)
      line(c, Array.from({ length: 41 }, (_, i) => [60 + ((end - 60 - r) * i) / 40, H / 2 + (i > 2 && i < 38 ? (i % 2 ? 18 : -18) : 0)]))
      c.fillStyle = HOT
      c.fillRect(end - r, H / 2 - r, r * 2, r * 2)
    },
    read: ([x], v) => `uzama ${x.toFixed(2)} m · periyot ${(2 * Math.PI * Math.sqrt(v.mass / v.stiffness)).toFixed(2)} s`,
    track: ([x]) => x,
  },
  orbit: {
    title: 'Yörünge',
    inputs: { speed: ['Başlangıç hızı', 0.4, 1.5, 1, '× dairesel'] },
    start: (v) => [1, 0, 0, v.speed],
    step: ([x, y, u, w], _v, dt) => { const r3 = Math.max(Math.hypot(x, y), 0.06) ** 3; const nu = u - (x / r3) * dt, nw = w - (y / r3) * dt; return [x + nu * dt, y + nw * dt, nu, nw] },
    draw: (c, [x, y], _v, trail) => {
      const P = (a: number, b: number): [number, number] => [W / 2 + a * 105, H / 2 - b * 105]
      line(c, trail.map(([a, b]) => P(a, b)), DIM, 2)
      dot(c, W / 2, H / 2, 24)
      dot(c, ...P(x, y), 9, INK)
    },
    read: (_s, v) => (v.speed >= Math.SQRT2 ? 'kaçış hızı: bir daha dönmez' : Math.abs(v.speed - 1) < 0.02 ? 'dairesel yörünge' : 'eliptik yörünge'),
  },
  wave: {
    title: 'Dalga',
    inputs: { amplitude: ['Genlik', 5, 120, 60, ''], wavelength: ['Dalga boyu', 40, 400, 180, ''], frequency: ['Frekans', 0.1, 3, 0.6, 'Hz'] },
    start: () => [0],
    step: ([t], _v, dt) => [t + dt],
    draw: (c, [t], v) => {
      const y = (x: number) => H / 2 - v.amplitude * Math.sin(2 * Math.PI * (x / v.wavelength - v.frequency * t))
      line(c, [[0, H / 2], [W, H / 2]], DIM, 2)
      line(c, Array.from({ length: W / 2 + 1 }, (_, i) => [i * 2, y(i * 2)]), HOT, 4)
      dot(c, W / 2, y(W / 2), 9, INK)
    },
    read: (_s, v) => `dalga hızı ${(v.wavelength * v.frequency).toFixed(0)} birim/s`,
  },
  incline: {
    title: 'Eğik düzlem',
    inputs: { angle: ['Eğim', 5, 70, 30, '°'], friction: ['Sürtünme katsayısı', 0, 1, 0.2, ''], gravity: ['Yerçekimi', 1, 25, 9.81, 'm/s²'] },
    start: () => [0, 0],
    step: ([d, u], v, dt) => { const a = v.gravity * (Math.sin(v.angle * rad) - v.friction * Math.cos(v.angle * rad)); return a <= 0 || d > 5 ? [d > 5 ? 5 : d, 0] : [d + u * dt, u + a * dt] },
    draw: (c, [d], v) => {
      const t = v.angle * rad, L = Math.min(560 / Math.cos(t), 310 / Math.sin(t)), o = [90, H - 34], top = [o[0] + L * Math.cos(t), o[1] - L * Math.sin(t)]
      c.fillStyle = '#232326'; c.beginPath(); c.moveTo(o[0], o[1]); c.lineTo(top[0], top[1]); c.lineTo(top[0], o[1]); c.fill()
      const k = 0.88 - (d / 5) * 0.78, p = [o[0] + (top[0] - o[0]) * k, o[1] + (top[1] - o[1]) * k]
      c.save(); c.translate(p[0], p[1]); c.rotate(-t); c.fillStyle = HOT; c.fillRect(-26, -44, 52, 44); c.restore()
      const m = [p[0] - 22 * Math.sin(t), p[1] - 22 * Math.cos(t)]
      arrow(c, m, [m[0], m[1] + 74], INK, 'ağırlık'); arrow(c, m, [m[0] - 66 * Math.sin(t) * 1.1, m[1] - 66 * Math.cos(t)], '#7db4ff', 'tepki')
      if (v.friction) arrow(c, m, [m[0] + (20 + 60 * v.friction) * Math.cos(t), m[1] - (20 + 60 * v.friction) * Math.sin(t)], '#7fd6a0', 'sürtünme')
    },
    read: ([d, u], v) => (Math.tan(v.angle * rad) <= v.friction ? 'Sürtünme yetiyor: kaymıyor' : `${d.toFixed(2)} m kaydı, hızı ${u.toFixed(2)} m/s · ivme ${(v.gravity * (Math.sin(v.angle * rad) - v.friction * Math.cos(v.angle * rad))).toFixed(2)} m/s²`),
    track: ([, u]) => u,
  },
  collision: {
    title: 'Çarpışma',
    inputs: { mass1: ['1. kütle', 0.5, 10, 2, 'kg'], mass2: ['2. kütle', 0.5, 10, 4, 'kg'], speed: ['1. cismin hızı', 1, 10, 5, 'm/s'], elastic: ['Esneklik', 0, 1, 1, ''] },
    start: (v) => [-4, 1, v.speed, 0, 0],
    step: ([x, y, u, w, hit], v, dt) => {
      const gap = (Math.sqrt(v.mass1) + Math.sqrt(v.mass2)) * 0.3
      if (!hit && y - x <= gap) {
        const M = v.mass1 + v.mass2, p = v.mass1 * u + v.mass2 * w, d = v.elastic * (u - w)
        ;[u, w, hit] = [(p - v.mass2 * d) / M, (p + v.mass1 * d) / M, 1]
      }
      return [x + u * dt, y + w * dt, u, w, hit]
    },
    draw: (c, [x, y, u, w], v) => {
      line(c, [[0, 270], [W, 270]], DIM, 2)
      for (const [q, m, s, col] of [[x, v.mass1, u, HOT], [y, v.mass2, w, '#7db4ff']] as const) {
        const r = Math.sqrt(m) * 21, px = W / 2 + q * 70
        dot(c, px, 270 - r, r, col)
        if (Math.abs(s) > 0.01) arrow(c, [px, 60], [px + s * 14, 60], col, `${Math.abs(s).toFixed(1)} m/s`)
      }
    },
    read: ([, , u, w], v) => `toplam momentum ${(v.mass1 * u + v.mass2 * w).toFixed(2)} kg·m/s (hep aynı) · kinetik enerji ${((v.mass1 * u * u + v.mass2 * w * w) / 2).toFixed(1)} J`,
  },
  refraction: {
    title: 'Işığın kırılması',
    inputs: { angle: ['Geliş açısı', 0, 89, 40, '°'], n1: ['Üst ortam (hava 1, su 1,33)', 1, 2.5, 1, ''], n2: ['Alt ortam (cam 1,5)', 1, 2.5, 1.5, ''] },
    start: () => [0],
    step: (s) => s,
    draw: (c, _s, v) => {
      c.fillStyle = 'rgb(125 180 255 / .2)'; c.fillRect(0, H / 2, W, H / 2)
      c.setLineDash([6, 7]); line(c, [[W / 2, 20], [W / 2, H - 20]], DIM, 2); c.setLineDash([])
      const t = v.angle * rad, q = (v.n1 / v.n2) * Math.sin(t), L = 178
      const end = (a: number, sx: number, sy: number) => [W / 2 + sx * L * Math.sin(a) * 1.5, H / 2 + sy * L * Math.cos(a)]
      arrow(c, end(t, -1, -1), [W / 2, H / 2], HOT, 'gelen')
      arrow(c, [W / 2, H / 2], end(t, 1, -1), q > 1 ? HOT : 'rgb(255 91 46 / .4)', 'yansıyan')
      if (q <= 1) arrow(c, [W / 2, H / 2], end(Math.asin(q), 1, 1), '#ffd166', 'kırılan')
    },
    read: (_s, v) => { const q = (v.n1 / v.n2) * Math.sin(v.angle * rad); return q > 1 ? 'Tam yansıma: ışık karşıya geçemez' : `kırılma açısı ${(Math.asin(q) / rad).toFixed(1)}°` },
  },
  lens: {
    title: 'İnce kenarlı mercek',
    inputs: { focus: ['Odak uzaklığı', 1, 4, 2, 'cm'], distance: ['Cismin uzaklığı', 0.5, 8, 5, 'cm'], height: ['Cismin boyu', 0.5, 2, 1, 'cm'] },
    start: () => [0],
    step: (s) => s,
    draw: (c, _s, v) => {
      const k = 40, o = [W / 2, H / 2], img = 1 / (1 / v.focus - 1 / v.distance), m = -img / v.distance
      line(c, [[0, o[1]], [W, o[1]]], DIM, 2)
      c.strokeStyle = '#7db4ff'; c.lineWidth = 4; c.beginPath(); c.ellipse(o[0], o[1], 14, 150, 0, 0, 7); c.stroke()
      for (const f of [-v.focus, v.focus]) { dot(c, o[0] + f * k, o[1], 5, '#7db4ff'); label(c, 'F', o[0] + f * k - 4, o[1] + 22, '#7db4ff') }
      const A = [o[0] - v.distance * k, o[1] - v.height * k]
      arrow(c, [A[0], o[1]], A, HOT, 'cisim')
      const go = (p: number[], q: number[]) => { const u = [q[0] - p[0], q[1] - p[1]], s = 900 / Math.hypot(u[0], u[1]); line(c, [p, [p[0] + u[0] * s, p[1] + u[1] * s]], '#ffd166', 1.5) }
      line(c, [A, [o[0], A[1]]], '#ffd166', 1.5); go([o[0], A[1]], [o[0] + v.focus * k, o[1]]); go(A, o)
      if (Number.isFinite(img) && Math.abs(img) < 30) {
        const B = [o[0] + img * k, o[1] - v.height * m * k]
        if (img < 0) { c.setLineDash([5, 6]); line(c, [o, B], '#ffd166', 1.5); line(c, [[o[0], A[1]], B], '#ffd166', 1.5); c.setLineDash([]) }
        arrow(c, [B[0], o[1]], B, '#7fd6a0', 'görüntü')
      }
    },
    read: (_s, v) => { const i = 1 / (1 / v.focus - 1 / v.distance); return Math.abs(v.focus - v.distance) < 0.03 ? 'Cisim tam odakta: görüntü oluşmaz' : `görüntü ${Math.abs(i).toFixed(1)} cm uzakta, ${Math.abs(i / v.distance).toFixed(2)} kat · ${i > 0 ? 'gerçek ve ters' : 'sanal ve düz'}` },
  },
  gas: {
    title: 'Gaz tanecikleri',
    inputs: { temperature: ['Sıcaklık', 50, 900, 300, 'K'], volume: ['Hacim', 0.3, 1, 0.7, ''] },
    start: () => Array.from({ length: 60 }, (_, i) => { const t = i * 2.4; return [((i * 37) % 100) / 100, ((i * 61) % 100) / 100, Math.cos(t), Math.sin(t)] }).flat(),
    step: (s, v, dt) => {
      const out = s.slice(), u = Math.sqrt(v.temperature / 300) * 0.5
      for (let i = 0; i < s.length; i += 4) for (const a of [0, 1]) {
        let x = s[i + a] + s[i + 2 + a] * u * dt * (a ? 1.8 : 1 / v.volume)
        if (x < 0 || x > 1) { out[i + 2 + a] = -s[i + 2 + a]; x = Math.min(Math.max(x, 0), 1) }
        out[i + a] = x
      }
      return out
    },
    draw: (c, s, v) => {
      const w = 560 * v.volume
      line(c, [[70, 60], [70, 320], [70 + w, 320], [70 + w, 60], [70, 60]], INK, 4)
      const hot = Math.min(v.temperature / 900, 1)
      for (let i = 0; i < s.length; i += 4) dot(c, 80 + s[i] * (w - 20), 70 + s[i + 1] * 240, 6, `rgb(${110 + 145 * hot} ${150 - 60 * hot} ${255 - 210 * hot})`)
    },
    read: (_s, v) => `basınç ${((v.temperature / 300 / v.volume) * 0.7).toFixed(2)} (başlangıçta 1) · sıcaklık artınca ya da hacim azalınca yükselir`,
  },
  interference: {
    title: 'Girişim',
    inputs: { distance: ['Kaynak aralığı', 30, 260, 120, ''], wavelength: ['Dalga boyu', 16, 80, 36, ''] },
    start: () => [0],
    step: ([t], _v, dt) => [t + dt],
    draw: (c, [t], v) => {
      const q = 6, A = [130, H / 2 - v.distance / 2], B = [130, H / 2 + v.distance / 2], k = (2 * Math.PI) / v.wavelength
      for (let x = 0; x < W; x += q) for (let y = 0; y < H; y += q) {
        const z = Math.sin(k * Math.hypot(x - A[0], y - A[1]) - t * 6) + Math.sin(k * Math.hypot(x - B[0], y - B[1]) - t * 6)
        c.fillStyle = z > 0 ? `rgb(255 91 46 / ${z / 2.2})` : `rgb(125 180 255 / ${-z / 2.6})`
        c.fillRect(x, y, q, q)
      }
      for (const p of [A, B]) dot(c, p[0], p[1], 7, INK)
    },
    read: () => 'Renkli çizgiler dalgaların birbirini güçlendirdiği, siyah yollar söndürdüğü yerler',
  },
  double_pendulum: {
    title: 'Çift sarkaç',
    inputs: { angle1: ['1. açı', -180, 180, 120, '°'], angle2: ['2. açı', -180, 180, 90, '°'] },
    start: (v) => [v.angle1 * rad, v.angle2 * rad, 0, 0],
    step: ([a, b, u, w], _v, dt) => {
      const g = 9.81, d = a - b, D = 3 - Math.cos(2 * d)
      const du = (-3 * g * Math.sin(a) - g * Math.sin(a - 2 * b) - 2 * Math.sin(d) * (w * w + u * u * Math.cos(d))) / D
      const dw = (2 * Math.sin(d) * (2 * u * u + 2 * g * Math.cos(a) + w * w * Math.cos(d))) / D
      const [nu, nw] = [u + du * dt, w + dw * dt]
      return [a + nu * dt, b + nw * dt, nu, nw]
    },
    draw: (c, [a, b], _v, trail) => {
      const o = [W / 2, H / 2 - 20], P = (x: number) => [o[0] + 92 * Math.sin(x), o[1] + 92 * Math.cos(x)], Q = (x: number, y: number) => { const p = P(x); return [p[0] + 92 * Math.sin(y), p[1] + 92 * Math.cos(y)] }
      line(c, trail.slice(-260).map(([x, y]) => Q(x, y)), 'rgb(255 91 46 / .5)', 2)
      line(c, [o, P(a), Q(a, b)], INK, 4)
      dot(c, P(a)[0], P(a)[1], 11, INK); dot(c, Q(a, b)[0], Q(a, b)[1], 13)
    },
    read: () => 'Çok küçük bir fark bambaşka bir yola götürür: kaos',
  },
}

export const SIM_KINDS = Object.keys(SIMS)


export function Simulation({ kind, values }: { kind: string; values?: Values }) {
  const sim = Object.hasOwn(SIMS, kind) ? SIMS[kind] : SIMS.projectile
  const [v, setV] = useState<Values>(() =>
    Object.fromEntries(Object.entries(sim.inputs).map(([k, [, min, max, start]]) => { const g = Number(values?.[k]); return [k, Number.isFinite(g) && values?.[k] != null ? Math.min(Math.max(g, min), max) : start] })))
  const [text, setText] = useState('')
  const [run, setRun] = useState(0)
  const [slow, setSlow] = useState(false)
  const [paused, setPaused] = useState(false)
  const pace = useRef(1)
  pace.current = paused ? 0 : slow ? 0.2 : 1
  const canvas = useRef<HTMLCanvasElement>(null)
  const graph = useRef<SVGPolylineElement>(null)

  useEffect(() => {
    const c = canvas.current!.getContext('2d')!
    c.setTransform(2, 0, 0, 2, 0, 0)
    let s = sim.start(v)
    const past: number[] = []
    const trail: number[][] = []
    let last = 0
    let told = 0
    let frame = requestAnimationFrame(function tick(now) {
      // Small fixed steps keep the physics right however slowly frames arrive.
      const dt = Math.min((now - (last || now)) / 1000, 0.05) * pace.current
      for (let i = 0; i < 20; i++) s = sim.step(s, v, dt / 20)
      last = now
      if (dt) {
        trail.push(s)
        if (sim.track) past.push(sim.track(s, v))
      }
      if (past.length > 400) past.shift()
      if (trail.length > 600) trail.shift()
      c.clearRect(0, 0, W, H)
      c.lineJoin = c.lineCap = 'round'
      sim.draw(c, s, v, trail)
      if (graph.current && past.length > 1) {
        const top = Math.max(...past.map(Math.abs)) || 1
        graph.current.setAttribute('points', past.map((y, i) => `${(i / 400) * W},${30 - (y / top) * 26}`).join(' '))
      }
      if (now - told > 150) {
        told = now
        setText(sim.read(s, v))
      }
      frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [sim, v, run])

  return (
    <figure className="visual">
      <figcaption>
        <span>{sim.title}</span>
        <button aria-pressed={paused} onClick={() => setPaused(!paused)}>{paused ? 'Devam' : 'Durdur'}</button>
        <button aria-pressed={slow} onClick={() => setSlow(!slow)}>Yavaş</button>
        <button onClick={() => setRun(run + 1)}>Baştan</button>
      </figcaption>
      <canvas className="sim" ref={canvas} width={W * 2} height={H * 2} role="img" aria-label={sim.title} />
      {sim.track && <svg className="sim-graph" viewBox={`0 0 ${W} 60`} aria-hidden><line x1={0} x2={W} y1={30} y2={30} /><polyline ref={graph} /></svg>}
      <p className="readout">{text}</p>
      <div className="sliders">
        {Object.entries(sim.inputs).map(([k, [label, min, max, , unit]]) => (
          <label key={k}>
            <span>{label}<b>{v[k].toFixed(max - min < 10 ? 2 : 0)} {unit}</b></span>
            <input type="range" min={min} max={max} step={(max - min) / 200} value={v[k]} onChange={(e) => setV({ ...v, [k]: +e.target.value })} />
          </label>
        ))}
      </div>
    </figure>
  )
}
