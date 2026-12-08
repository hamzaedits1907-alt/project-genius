import { count, keep } from '../life'
import { useState } from 'react'
import { Markdown } from '../Markdown'

// Cards, charts and diagrams. The model gives the content; sizes and places are worked out here.
export type InfoItem = { title: string; detail?: string; value?: number; unit?: string; parent?: string }
export const KINDS = ['cards', 'compare', 'steps', 'flow', 'cycle', 'timeline', 'tree', 'mindmap', 'venn', 'bars', 'columns', 'line', 'pie'] as const
export type InfoKind = (typeof KINDS)[number]

const COLORS = ['var(--accent)', 'var(--blue)', 'var(--green)', '#ffb02e', '#c490f2', '#8b94a1', '#ff8fb3', '#5fd1c9']
const nf = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2 })
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0)
const shown = (i: InfoItem) => `${nf.format(num(i.value))}${i.unit ? ` ${i.unit}` : ''}`

/** Splits text into lines of about `n` letters for drawings, where nothing wraps on its own. */
export function wrap(text: string, n: number, max = 3): string[] {
  const out: string[] = ['']
  for (const w of text.split(/\s+/)) {
    if (out.at(-1) && out.at(-1)!.length + w.length + 1 > n) out.push(w)
    else out[out.length - 1] = `${out.at(-1)} ${w}`.trim()
  }
  return out.length > max ? [...out.slice(0, max - 1), out.slice(max - 1).join(' ').slice(0, n - 1) + '…'] : out
}

function Lines({ x, y, text, n, cls, max }: { x: number; y: number; text: string; n: number; cls?: string; max?: number }) {
  const ls = wrap(text, n, max)
  return <text className={cls} textAnchor="middle" x={x} y={y - (ls.length - 1) * 9}>{ls.map((l, i) => <tspan key={i} x={x} dy={i ? 18 : 0}>{l}</tspan>)}</text>
}

const List = ({ kind, items }: { kind: string; items: InfoItem[] }) => (
  <ol className={`info-${kind}`}>
    {items.map((i, n) => (
      <li key={n}>
        {kind === 'steps' && <b className="nr">{n + 1}</b>}
        <div>
          {i.value != null && <span className="value">{shown(i)}</span>}
          <strong>{i.title}</strong>
          {i.detail && <Markdown text={i.detail} />}
        </div>
      </li>
    ))}
  </ol>
)

function Bars({ items }: { items: InfoItem[] }) {
  const top = Math.max(...items.map((i) => Math.abs(num(i.value))), 1e-9)
  return (
    <ul className="info-bars">
      {items.map((i, n) => <li key={n}><span>{i.title}</span><div><i className={num(i.value) < 0 ? 'minus' : ''} style={{ width: `${(Math.abs(num(i.value)) / top) * 100}%` }} /></div><b>{shown(i)}</b></li>)}
    </ul>
  )
}

export function Chart({ items, line }: { items: InfoItem[]; line: boolean }) {
  const W = 720, H = 340, B = 56, T = 34
  const vals = items.map((i) => num(i.value))
  const lo = Math.min(0, ...vals), hi = Math.max(0, ...vals) || 1
  const Y = (v: number) => T + ((hi - v) / (hi - lo || 1)) * (H - T - B)
  const step = (W - 40) / items.length, X = (n: number) => 20 + step * (n + 0.5)
  const bar = Math.min(step * 0.62, 84)
  // With many points only some get a number, so numbers never touch.
  const every = Math.ceil((Math.max(...items.map((i) => shown(i).length)) * 8 + 8) / step)
  return (
    <svg className="info-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={items.map((i) => `${i.title} ${shown(i)}`).join(', ')}>
      <line x1={12} x2={W - 12} y1={Y(0)} y2={Y(0)} stroke="rgb(243 241 236 / .3)" />
      {line && <polyline points={vals.map((v, n) => `${X(n)},${Y(v)}`).join(' ')} fill="none" stroke="var(--accent)" strokeWidth={3} strokeLinejoin="round" />}
      {items.map((i, n) => {
        const y = Y(vals[n])
        return (
          <g key={n}>
            <title>{`${i.title}: ${shown(i)}`}</title>
            {line ? <circle cx={X(n)} cy={y} r={5} fill="var(--accent)" /> : <rect x={X(n) - bar / 2} y={Math.min(y, Y(0))} width={bar} height={Math.max(Math.abs(y - Y(0)), 1)} rx={4} fill="var(--accent)" />}
            {n % every === 0 && <text textAnchor="middle" className="strong" x={X(n)} y={vals[n] < 0 && !line ? y + 18 : y - 10}>{shown(i)}</text>}
            {n % Math.ceil(44 / step) === 0 && <Lines x={X(n)} y={H - 24} text={i.title} n={Math.max(Math.floor((step * Math.ceil(44 / step)) / 8), 4)} max={2} cls="dim" />}
          </g>
        )
      })}
    </svg>
  )
}

export function Pie({ items }: { items: InfoItem[] }) {
  const all = items.map((i) => Math.max(num(i.value), 0)), sum = all.reduce((a, b) => a + b, 0) || 1
  let at = 0
  return (
    <div className="info-pie">
      <svg viewBox="-110 -110 220 220" role="img" aria-label={items.map((i) => `${i.title} ${shown(i)}`).join(', ')}>
        {all.map((v, n) => {
          const [a, b] = [at / sum, (at += v) / sum].map((t) => t * 2 * Math.PI - Math.PI / 2)
          if (v / sum > 0.9999) return <circle key={n} r={76} fill="none" stroke={COLORS[n % 8]} strokeWidth={46} />
          return <path key={n} fill="none" stroke={COLORS[n % 8]} strokeWidth={46} d={`M${76 * Math.cos(a + 0.012)} ${76 * Math.sin(a + 0.012)}A76 76 0 ${b - a > Math.PI ? 1 : 0} 1 ${76 * Math.cos(b - 0.012)} ${76 * Math.sin(b - 0.012)}`} />
        })}
      </svg>
      <ul>{items.map((i, n) => <li key={n}><i style={{ background: COLORS[n % 8] }} /><span>{i.title}</span><b>%{nf.format(Math.round((all[n] / sum) * 1000) / 10)}</b></li>)}</ul>
    </div>
  )
}

function Cycle({ items }: { items: InfoItem[] }) {
  const n = items.length, W = 720, H = 460, cx = W / 2, cy = H / 2, rx = 250, ry = 165
  const at = (i: number) => { const t = (i / n) * 2 * Math.PI - Math.PI / 2; return [cx + rx * Math.cos(t), cy + ry * Math.sin(t)] }
  return (
    <svg className="info-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={items.map((i) => i.title).join(', sonra ')}>
      {items.map((_, i) => {
        // The arrow runs on the ring between two boxes.
        const pts = Array.from({ length: 41 }, (_, q) => at(i + q / 40)).filter(([x, y]) => [at(i), at(i + 1)].every(([a, b]) => Math.abs(x - a) > 86 || Math.abs(y - b) > 38))
        return pts.length > 1 && <polyline key={i} points={pts.map((p) => p.join()).join(' ')} fill="none" stroke="var(--accent)" strokeWidth={3} markerEnd="url(#info-head)" />
      })}
      {items.map((i, k) => { const [x, y] = at(k); return <g key={k}><rect x={x - 80} y={y - 32} width={160} height={64} rx={14} className="node" /><Lines x={x} y={y + 5} text={i.title} n={19} max={3} cls="strong" /></g> })}
      <defs><marker id="info-head" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0L10 5L0 10z" fill="var(--accent)" /></marker></defs>
    </svg>
  )
}

type Node = InfoItem & { kids: Node[]; x: number; y: number; span: number }
/** Leaves side by side, parents centred over their children: nothing can overlap. */
export function treeOf(items: InfoItem[]): Node {
  const nodes: Node[] = items.map((i) => ({ ...i, kids: [], x: 0, y: 0, span: 1 }))
  const root = nodes.find((i) => !i.parent) ?? nodes[0]
  const reach = (from: Node, seen = new Set<Node>([from])): Set<Node> => {
    for (const n of nodes) if (!seen.has(n) && n.parent === from.title) { seen.add(n); from.kids.push(n); reach(n, seen) }
    return seen
  }
  const seen = reach(root)
  // Whatever hangs in the air, such as a misspelt parent or a ring, goes under the root.
  for (const n of nodes) if (!seen.has(n)) { seen.add(n); root.kids.push(n); reach(n, seen) }
  let leaf = 0
  const place = (n: Node, depth: number) => {
    n.y = depth
    if (!n.kids.length) n.x = leaf++
    else { n.kids.forEach((k) => place(k, depth + 1)); n.x = (n.kids[0].x + n.kids.at(-1)!.x) / 2 }
  }
  place(root, 0)
  root.span = leaf
  return root
}

function Tree({ items, side }: { items: InfoItem[]; side?: boolean }) {
  const root = treeOf(items)
  const all: Node[] = []
  const walk = (n: Node) => { all.push(n); n.kids.forEach(walk) }
  walk(root)
  const depth = Math.max(...all.map((n) => n.y)) + 1
  // A wide tree reads better lying down.
  const flat = side || root.span > 5
  const [bw, bh] = flat ? [190, 54] : [132, 58]
  const [W, H] = flat ? [depth * 240, root.span * 68 + 16] : [Math.max(root.span * 146, 420), depth * 112]
  const X = (n: Node) => (flat ? n.y * 240 + 120 : ((n.x + 0.5) / root.span) * W)
  const Y = (n: Node) => (flat ? n.x * 68 + 42 : n.y * 112 + 56)
  return (
    <div className="info-wide">
      <svg className="info-svg" viewBox={`0 0 ${W} ${H}`} style={{ minWidth: Math.min(W, 1100) * 0.85, maxWidth: W * 1.1, margin: '0 auto' }} role="img" aria-label={all.map((n) => n.title).join(', ')}>
        {all.flatMap((n) => n.kids.map((k, i) => {
          const [a, b, c, d] = flat ? [X(n) + bw / 2, Y(n), X(k) - bw / 2, Y(k)] : [X(n), Y(n) + bh / 2, X(k), Y(k) - bh / 2]
          return <path key={`${n.title}${i}`} fill="none" stroke="var(--muted)" strokeWidth={2} d={flat ? `M${a} ${b}C${(a + c) / 2} ${b} ${(a + c) / 2} ${d} ${c} ${d}` : `M${a} ${b}C${a} ${(b + d) / 2} ${c} ${(b + d) / 2} ${c} ${d}`} />
        }))}
        {all.map((n, i) => <g key={i}><title>{n.detail ?? n.title}</title><rect x={X(n) - bw / 2} y={Y(n) - bh / 2} width={bw} height={bh} rx={12} className={n.y ? 'node' : 'node root'} /><Lines x={X(n)} y={Y(n) + 5} text={n.title} n={flat ? 23 : 15} max={3} cls={n.y ? 'strong' : 'strong on'} /></g>)}
      </svg>
    </div>
  )
}

function Venn({ items }: { items: InfoItem[] }) {
  // Items without a parent are the circles; one whose parent names several ("A + B") lies in their overlap.
  const sets = items.filter((i) => !i.parent).slice(0, 3)
  const at = sets.length === 3 ? [[290, 175], [430, 175], [360, 295]] : sets.length === 2 ? [[280, 220], [440, 220]] : [[360, 220]]
  const R = sets.length === 3 ? 135 : 160
  const mid = [360, sets.length === 3 ? 215 : 220]
  const inside = items.filter((i) => i.parent).map((i) => {
    const hits = sets.map((s, n) => (i.parent!.toLocaleLowerCase('tr').includes(s.title.toLocaleLowerCase('tr')) ? n : -1)).filter((n) => n >= 0)
    const c = hits.length ? hits.reduce(([x, y], n) => [x + at[n][0] / hits.length, y + at[n][1] / hits.length], [0, 0]) : mid
    // Away from the middle for one set, towards it for an overlap.
    const k = hits.length === 1 ? 1.5 : hits.length === sets.length ? 0 : 1.55
    return { i, x: mid[0] + (c[0] - mid[0]) * k, y: mid[1] + (c[1] - mid[1]) * k, key: hits.join() }
  })
  return (
    <svg className="info-svg" viewBox="0 0 720 450" role="img" aria-label={items.map((i) => i.title).join(', ')}>
      {sets.map((_, n) => <circle key={n} cx={at[n][0]} cy={at[n][1]} r={R} fill={COLORS[n]} fillOpacity={0.22} stroke={COLORS[n]} strokeWidth={2.5} />)}
      {sets.map((s, n) => {
        const [x, y] = sets.length === 3 ? [[130, 60], [590, 60], [360, 444]][n] : sets.length === 2 ? [[230, 44], [490, 44]][n] : [360, 44]
        return <Lines key={n} x={x} y={y} text={s.title} n={22} max={2} cls="strong big" />
      })}
      {inside.map((p, n) => <Lines key={n} x={p.x} y={p.y + 5 + (inside.slice(0, n).filter((o) => o.key === p.key).length - (inside.filter((o) => o.key === p.key).length - 1) / 2) * 24} text={p.i.title} n={p.key.length > 2 ? 12 : 16} max={2} />)}
    </svg>
  )
}

export function Info({ kind, title, items }: { kind: string; title?: string; items: InfoItem[] }) {
  // Model output: anything without a name is left out.
  const [ok] = useState(() => items.filter((i) => i && typeof i.title === 'string' && i.title.trim()).slice(0, 40).map((i) => ({ ...i, detail: i.detail == null ? undefined : String(i.detail), parent: i.parent ? String(i.parent) : undefined })))
  if (!ok.length) return null
  const has = ok.some((i) => i.value != null)
  const body = () => {
    switch (kind) {
      case 'bars': return has ? <Bars items={ok} /> : <List kind="cards" items={ok} />
      case 'columns': case 'line': return has ? <Chart items={ok} line={kind === 'line'} /> : <List kind="cards" items={ok} />
      case 'pie': return has ? <Pie items={ok} /> : <List kind="cards" items={ok} />
      case 'cycle': return ok.length > 2 && ok.length < 9 ? <Cycle items={ok} /> : <List kind="flow" items={ok} />
      case 'tree': case 'mindmap': return <Tree items={ok} side={kind === 'mindmap'} />
      case 'venn': return <Venn items={ok} />
      case 'flow': case 'steps': case 'timeline': case 'compare': return <List kind={kind} items={ok} />
      default: return <List kind="cards" items={ok} />
    }
  }
  return <figure className="visual info">{title && <figcaption><span>{title}</span></figcaption>}{body()}</figure>
}

export type Question = { question: string; options: string[]; answer: number; why?: string }
export function Quiz({ title, subject, questions }: { title?: string; subject?: string; questions: Question[] }) {
  const [list] = useState(() => questions.filter((q) => q?.question && Array.isArray(q.options) && q.options.length > 1 && q.options[q.answer] != null).slice(0, 20))
  const [at, setAt] = useState(0)
  const [picked, setPicked] = useState<number | null>(null)
  const [right, setRight] = useState(0)
  if (!list.length) return null
  const q = list[at]
  if (!q)
    return <figure className="visual quiz"><figcaption><span>{title}</span></figcaption><div><p className="score">{right} / {list.length}</p><button className="primary" onClick={() => { setAt(0); setRight(0); setPicked(null) }}>Baştan çöz</button></div></figure>
  return (
    <figure className="visual quiz">
      <figcaption><span>{title}</span><small>{at + 1} / {list.length}</small></figcaption>
      <div>
        <Markdown text={q.question} />
        {q.options.map((o, i) => <button key={i} disabled={picked != null} className={picked == null ? '' : i === q.answer ? 'right' : i === picked ? 'wrong' : ''} onClick={() => { setPicked(i); if (i === q.answer) { setRight(right + 1); count({ right: 1 }) } else { count({ wrong: 1 }); keep(q.question, `${q.options[q.answer]}${q.why ? `\n\n${q.why}` : ''}`, subject || title) } }}><Markdown text={String(o)} /></button>)}
        {picked != null && <div className="why" role="status"><strong>{picked === q.answer ? 'Doğru' : 'Yanlış'}</strong>{q.why && <Markdown text={q.why} />}<button className="primary" autoFocus onClick={() => { setAt(at + 1); setPicked(null) }}>{at + 1 < list.length ? 'Sıradaki' : 'Bitir'}</button></div>}
      </div>
    </figure>
  )
}

export function Cards({ title, subject, cards }: { title?: string; subject?: string; cards: { front: string; back: string }[] }) {
  const [list] = useState(() => cards.filter((c) => c?.front && c.back))
  const [at, setAt] = useState(0)
  const [back, setBack] = useState(false)
  if (!list.length) return null
  const go = (d: number) => { setAt((at + d + list.length) % list.length); setBack(false) }
  return (
    <figure className="visual quiz">
      <figcaption><span>{title}</span><small>{at + 1} / {list.length}</small></figcaption>
      <div>
        <button className={back ? 'flash back' : 'flash'} onClick={() => setBack(!back)} aria-label="Kartı çevir"><Markdown text={String(back ? list[at].back : list[at].front)} /></button>
        <div className="row"><button onClick={() => go(-1)}>Önceki</button><button onClick={() => go(1)}>Sonraki</button>{back && <button onClick={() => { keep(list[at].front, list[at].back, subject || title); count({ wrong: 1 }); go(1) }}>Bilemedim, yine sor</button>}</div>
      </div>
    </figure>
  )
}

/** Worked maths, one line at a time. */
export function Steps({ title, steps }: { title?: string; steps: { math?: string; say?: string }[] }) {
  const [n, setN] = useState(1)
  const list = steps.filter((s) => s?.math || s?.say)
  return (
    <figure className="visual worked">
      <figcaption><span>{title}</span>{n < list.length && <button onClick={() => setN(list.length)}>Hepsini göster</button>}</figcaption>
      <ol>{list.slice(0, n).map((s, i) => <li key={i}>{s.say && <Markdown text={s.say} />}{s.math && <Markdown text={`$$${s.math.replace(/^\$+|\$+$/g, '')}$$`} />}</li>)}</ol>
      {n < list.length && <button className="primary" onClick={() => setN(n + 1)}>Sonraki adım</button>}
    </figure>
  )
}
