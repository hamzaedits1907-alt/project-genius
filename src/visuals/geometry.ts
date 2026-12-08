// Exact constructions. The model says what is to be built ("H = foot C A B"); the numbers come from here.
export type P = [number, number]
export type Item =
  | { kind: 'line'; a: P; b: P; dash?: boolean; arrow?: boolean; color?: string; thin?: boolean }
  | { kind: 'area'; points: P[]; color?: string }
  | { kind: 'circle'; at: P; r: number; dash?: boolean; color?: string }
  | { kind: 'angle'; at: P; from: number; sweep: number; right: boolean; text: string }
  | { kind: 'dim'; a: P; b: P; text: string; side: number }
  | { kind: 'tick'; at: P; dir: number; n: number }
  | { kind: 'dot'; at: P; name: string }
  | { kind: 'word'; at: P; text: string }
export type Figure = { items: Item[]; points: Record<string, P>; axes: boolean }

const sub = (a: P, b: P): P => [a[0] - b[0], a[1] - b[1]]
const add = (a: P, b: P, k = 1): P => [a[0] + b[0] * k, a[1] + b[1] * k]
const len = (a: P) => Math.hypot(a[0], a[1])
const unit = (a: P): P => { const l = len(a); if (l < 1e-12) throw new Error('two points are in the same place'); return [a[0] / l, a[1] / l] }
const turn = (a: P): P => [-a[1], a[0]]
const cross = (a: P, b: P) => a[0] * b[1] - a[1] * b[0]
const dotp = (a: P, b: P) => a[0] * b[0] + a[1] * b[1]
const rot = (p: P, o: P, deg: number): P => { const t = (deg * Math.PI) / 180, d = sub(p, o); return [o[0] + d[0] * Math.cos(t) - d[1] * Math.sin(t), o[1] + d[0] * Math.sin(t) + d[1] * Math.cos(t)] }
export const short = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',')

function meet(a: P, b: P, c: P, d: P): P {
  const u = sub(b, a), v = sub(d, c), k = cross(u, v)
  if (Math.abs(k) < 1e-9) throw new Error('those lines are parallel and never meet')
  return add(a, u, cross(sub(c, a), v) / k)
}
const foot = (p: P, a: P, b: P): P => { const u = unit(sub(b, a)); return add(a, u, dotp(sub(p, a), u)) }
/** Where circles round a and b meet, on the left of a to b. */
function circles(a: P, r: number, b: P, s: number): P {
  const d = len(sub(b, a)), x = (d * d + r * r - s * s) / (2 * d), y2 = r * r - x * x
  if (!(d > 0) || y2 < -1e-9) throw new Error(`sides ${short(d)}, ${short(r)} and ${short(s)} cannot form a triangle`)
  const u = unit(sub(b, a))
  return add(add(a, u, x), turn(u), Math.sqrt(Math.max(y2, 0)))
}
const incentre = (a: P, b: P, c: P): P => { const A = len(sub(b, c)), B = len(sub(a, c)), C = len(sub(a, b)), s = A + B + C; return [(A * a[0] + B * b[0] + C * c[0]) / s, (A * a[1] + B * b[1] + C * c[1]) / s] }
const mid = (a: P, b: P): P => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]

export const HELP = `One construction per entry, words separated by spaces. Points are capital letters; lengths and angles are worked out exactly, so never calculate coordinates you can construct.
New points: "A = 0 0" | "C = sss A B 5 4" (AC=5, BC=4, left of A to B) | "C = asa A B 60 50" (angles at A and B) | "M = mid A B" | "P = on A B 0.3" | "H = foot C A B" (perpendicular from C to line AB) | "X = meet A B C D" (lines AB and CD) | "D = shift A B C" (A moved like B to C, for parallels) | "Q = rotate P O 90" | "T = tangent P O 3" (touch point from P to the circle round O; "tangent2" is the other) | "O = circumcentre A B C" | "I = incentre A B C" | "G = centroid A B C" | "K = circlepoint O 3 40" (at 40 degrees)
Draw: "poly A B C" (filled outline) | "seg A B" | "dash A B" | "line A B" | "vector A B name" | "circle O 3" or "circle O A" | "regular A B 6" (regular polygon on side AB) | "angle A B C" (at B; its size is written, 90 gets the square mark; add a name to write that instead) | "dim A B" (measure line with the length; add text to write that instead) | "tick A B 1" (equal sides) | "bisector A B C" | "perp P A B" | "parallel P A B" | "text A word" | "axes"`

/** Carries out the constructions. Throws an explanation the model can act on. */
export function build(lines: string[]): Figure {
  const points: Record<string, P> = {}
  const items: Item[] = []
  let axes = false
  for (const raw of lines.slice(0, 80)) {
    const words = raw.trim().replace(/[(),;]/g, ' ').replace(/\s*=\s*/, ' = ').split(/\s+/).filter(Boolean)
    if (!words.length) continue
    try {
      const named = words[1] === '=' ? words[0] : ''
      const [cmd, ...a] = named ? words.slice(2) : words
      const pt = (i: number): P => points[a[i]] ?? (() => { throw new Error(`there is no point ${a[i] ?? '(missing)'}`) })()
      const nr = (v: string | undefined): number => { const n = Number(String(v).replace(',', '.')); if (v == null || !Number.isFinite(n)) throw new Error(`${v ?? 'a number'} is not a number`); return n }
      const rest = (from: number) => a.slice(from).join(' ')
      const seg = (p: P, q: P, o: object = {}) => items.push({ kind: 'line', a: p, b: q, ...o })
      const long = (p: P, q: P, o: object = {}) => { const u = sub(q, p), k = Math.max(0.35, 1.2 / (len(u) || 1)); seg(add(p, u, -k), add(q, u, k), o) }
      if (named) {
        if (points[named]) throw new Error(`${named} exists already`)
        const make: Record<string, () => P> = {
          sss: () => circles(pt(0), nr(a[2]), pt(1), nr(a[3])),
          asa: () => meet(pt(0), rot(pt(1), pt(0), nr(a[2])), pt(1), rot(pt(0), pt(1), -nr(a[3]))),
          mid: () => mid(pt(0), pt(1)),
          on: () => add(pt(0), sub(pt(1), pt(0)), nr(a[2])),
          foot: () => foot(pt(0), pt(1), pt(2)),
          meet: () => meet(pt(0), pt(1), pt(2), pt(3)),
          shift: () => add(pt(0), sub(pt(2), pt(1))),
          rotate: () => rot(pt(0), pt(1), nr(a[2])),
          tangent: () => tangent(1),
          tangent2: () => tangent(-1),
          circumcentre: () => { const [A, B, C] = [pt(0), pt(1), pt(2)], m = mid(A, B), n = mid(B, C); return meet(m, add(m, turn(sub(B, A))), n, add(n, turn(sub(C, B)))) },
          incentre: () => incentre(pt(0), pt(1), pt(2)),
          centroid: () => { const [A, B, C] = [pt(0), pt(1), pt(2)]; return [(A[0] + B[0] + C[0]) / 3, (A[1] + B[1] + C[1]) / 3] },
          circlepoint: () => rot(add(pt(0), [nr(a[1]), 0]), pt(0), nr(a[2])),
          point: () => [nr(a[0]), nr(a[1])],
        }
        const tangent = (side: number): P => {
          const [p, o, r] = [pt(0), pt(1), nr(a[2])], d = len(sub(p, o))
          if (d <= r) throw new Error('the point is inside the circle, so there is no tangent')
          return rot(add(o, unit(sub(p, o)), r), o, (side * Math.acos(r / d) * 180) / Math.PI)
        }
        const p = Object.hasOwn(make, cmd) ? make[cmd]() : ([nr(cmd), nr(a[0])] as P)
        if (!p.every(Number.isFinite)) throw new Error('that point does not exist')
        points[named] = p
        items.push({ kind: 'dot', at: p, name: named })
        continue
      }
      const draw: Record<string, () => void> = {
        poly: () => { const ps = a.map((_, i) => pt(i)); if (ps.length < 3) throw new Error('needs three points'); items.push({ kind: 'area', points: ps }); ps.forEach((p, i) => seg(p, ps[(i + 1) % ps.length])) },
        seg: () => seg(pt(0), pt(1)),
        dash: () => seg(pt(0), pt(1), { dash: true }),
        line: () => long(pt(0), pt(1)),
        vector: () => { seg(pt(0), pt(1), { arrow: true, color: 'accent' }); if (rest(2)) items.push({ kind: 'word', at: mid(pt(0), pt(1)), text: rest(2) }) },
        circle: () => { const r = points[a[1]] ? len(sub(pt(1), pt(0))) : nr(a[1]); if (!(r > 0)) throw new Error('the radius must be above 0'); items.push({ kind: 'circle', at: pt(0), r }) },
        regular: () => {
          const n = Math.round(nr(a[2]))
          if (n < 3 || n > 24) throw new Error('3 to 24 sides')
          const ps = [pt(0), pt(1)]
          while (ps.length < n) ps.push(rot(ps.at(-2)!, ps.at(-1)!, -(180 - 360 / n)))
          items.push({ kind: 'area', points: ps })
          ps.forEach((p, i) => seg(p, ps[(i + 1) % n]))
        },
        angle: () => {
          const [A, B, C] = [unit(sub(pt(0), pt(1))), pt(1), unit(sub(pt(2), pt(1)))]
          const sweep = Math.atan2(cross(A, C), dotp(A, C)), deg = Math.abs((sweep * 180) / Math.PI)
          items.push({ kind: 'angle', at: B, from: Math.atan2(A[1], A[0]), sweep, right: Math.abs(deg - 90) < 1e-6, text: rest(3) || `${short(deg)}°` })
        },
        dim: () => items.push({ kind: 'dim', a: pt(0), b: pt(1), text: rest(2) || short(len(sub(pt(1), pt(0)))), side: 1 }),
        tick: () => { const d = sub(pt(1), pt(0)); items.push({ kind: 'tick', at: mid(pt(0), pt(1)), dir: Math.atan2(d[1], d[0]), n: a[2] ? Math.min(Math.max(nr(a[2]), 1), 3) : 1 }) },
        bisector: () => { const [A, B, C] = [pt(0), pt(1), pt(2)]; const dir = add(unit(sub(A, B)), unit(sub(C, B))); seg(B, len(dir) < 1e-9 ? add(B, turn(unit(sub(A, B))), len(sub(A, B))) : meetOr(B, add(B, dir), A, C), { dash: true, color: 'accent' }) },
        perp: () => { const [p, A, B] = [pt(0), pt(1), pt(2)], f = foot(p, A, B); if (len(sub(p, f)) > 1e-9) { seg(p, f, { dash: true, color: 'accent' }); items.push({ kind: 'angle', at: f, from: Math.atan2(p[1] - f[1], p[0] - f[0]), sweep: Math.PI / 2, right: true, text: '90°' }) } else long(p, add(p, turn(sub(B, A))), { dash: true, color: 'accent' }) },
        parallel: () => { const d = sub(pt(2), pt(1)); long(add(pt(0), d, -0.5), add(pt(0), d, 0.5), { color: 'accent' }) },
        text: () => items.push({ kind: 'word', at: pt(0), text: rest(1) }),
        axes: () => { axes = true },
      }
      const meetOr = (p: P, q: P, r: P, s: P) => { try { return meet(p, q, r, s) } catch { return q } }
      if (!Object.hasOwn(draw, cmd)) throw new Error(`"${cmd}" is not a construction`)
      draw[cmd]()
    } catch (e) {
      throw new Error(`"${raw}": ${(e as Error).message}`)
    }
  }
  // Measure lines go on the outside: away from the middle of everything.
  const all = [...Object.values(points), ...items.flatMap((i) => (i.kind === 'area' ? i.points : []))]
  if (!all.length) throw new Error('no points')
  const c: P = [all.reduce((s, p) => s + p[0], 0) / all.length, all.reduce((s, p) => s + p[1], 0) / all.length]
  for (const i of items) if (i.kind === 'dim') i.side = cross(sub(i.b, i.a), sub(c, i.a)) > 0 ? -1 : 1
  return { items, points, axes }
}

/** What was built, in numbers the model can rely on when it talks about it. */
export const facts = (f: Figure) =>
  [...Object.entries(f.points).map(([n, p]) => `${n}(${short(p[0])}; ${short(p[1])})`), ...f.items.flatMap((i) => (i.kind === 'angle' || i.kind === 'dim' ? [`${i.kind} ${i.text}`] : []))].join(', ')
