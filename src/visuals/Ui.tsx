import { ArrowDown, ArrowRight, Book, Brain, Calendar, Check, ChevronDown, Clock, Cloud, Code, Database, FileText, Globe, Heart, Home, Lightbulb, Lock, Mail, MapPin, MessageCircle, Minus, Monitor, Music, Phone, Plus, Rocket, Search, Server, Settings, Shield, ShoppingCart, Star, Sun, Target, TriangleAlert, User, Users, Utensils, Wallet, Wrench, X, Zap, type LucideIcon } from 'lucide-react'
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'
import { Markdown } from '../Markdown'
import { Lab } from './Lab'
import { Chart, Pie, type InfoItem } from './Info'
import { calc, controls, fill, fmt, number, readUi, rowsOf, safe, type Node, type Vars } from './markup'

const ICONS: Record<string, LucideIcon> = { arrow: ArrowRight, book: Book, brain: Brain, calendar: Calendar, check: Check, clock: Clock, cloud: Cloud, code: Code, database: Database, file: FileText, globe: Globe, heart: Heart, home: Home, idea: Lightbulb, lock: Lock, mail: Mail, map: MapPin, chat: MessageCircle, screen: Monitor, music: Music, phone: Phone, rocket: Rocket, search: Search, server: Server, settings: Settings, shield: Shield, cart: ShoppingCart, star: Star, sun: Sun, target: Target, warning: TriangleAlert, user: User, users: Users, food: Utensils, money: Wallet, tool: Wrench, cross: X, energy: Zap }

const Icon = ({ name, size = 18 }: { name?: string; size?: number }) => {
  const I = name && Object.hasOwn(ICONS, name) ? ICONS[name] : null
  return I ? <I className="ui-icon" size={size} strokeWidth={1.75} aria-hidden /> : null
}

const tone = (t?: string) => (/^(good|ok|green|success)$/.test(t ?? '') ? ' good' : /^(bad|red|error|danger)$/.test(t ?? '') ? ' bad' : /^(warn|warning|yellow)$/.test(t ?? '') ? ' warn' : /^(accent|info|key|primary)$/.test(t ?? '') ? ' key' : '')

type Box = { vars: Vars; set: (name: string, v: number) => void; ask?: (text: string) => void }
const Ctx = createContext<Box>({ vars: {}, set: () => {} })

/** An answer: markdown, with cards, bars, flows and things to set in between. */
export function Ui({ text, live, ask }: { text: string; live?: boolean; ask?: (text: string) => void }) {
  const nodes = useMemo(() => readUi(text, live), [text, live])
  const { list, lets } = useMemo(() => controls(nodes), [nodes])
  const [own, setOwn] = useState<Vars>({})
  const vars: Vars = {}
  for (const c of list) vars[c.name] = own[c.name] ?? c.start
  for (const [name, x] of lets) vars[name] = safe(() => calc(x.replace(/^\{(.*)\}$/, '$1'), vars), 0)
  // Plain text stays what it was.
  if (nodes.every((n) => typeof n === 'string')) return <Markdown text={nodes.join('')} />
  return <Ctx value={{ vars, set: (name, v) => setOwn((o) => ({ ...o, [name]: v })), ask }}><div className="ui"><Kids nodes={nodes} /></div></Ctx>
}

const INPUT = /^(slider|stepper|switch|choice)$/
const group = (n: Node) => (typeof n === 'string' ? '' : n.tag === 'stat' || n.tag === 'card' ? 'ui-grid' : INPUT.test(n.tag) ? 'ui-set' : n.tag === 'ask' ? 'ui-asks' : '')

/** Neighbours of a kind stand together, whether or not the model put them into a grid. */
function Kids({ nodes, loose }: { nodes: Node[]; loose?: boolean }) {
  const { vars } = useContext(Ctx)
  const out: ReactNode[] = []
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]
    if (typeof n === 'string') { out.push(<Markdown key={i} text={fill(n, vars)} />); continue }
    const g = group(n)
    if (!g || (loose && g === 'ui-grid')) { out.push(<Piece key={i} n={n} />); continue }
    const from = i
    while (i + 1 < nodes.length && group(nodes[i + 1]) === g) i++
    out.push(<div key={from} className={g}>{nodes.slice(from, i + 1).map((k, j) => <Piece key={j} n={k as Exclude<Node, string>} />)}</div>)
  }
  return out
}

function Piece({ n }: { n: Exclude<Node, string> }) {
  const { vars, set, ask } = useContext(Ctx)
  const a = n.attrs
  const say = (s = '') => fill(s, vars)
  const t = tone(a.tone)
  switch (n.tag) {
    case 'grid': return <div className="ui-grid"><Kids nodes={n.kids} loose /></div>
    case 'card': return <section className={`ui-card${t}${a.best ? ' best' : ''}`}>{a.best && <em>{a.best === 'true' ? 'Önerim' : a.best}</em>}{(a.title || a.icon) && <header><Icon name={a.icon} />{a.title && <h4>{say(a.title)}</h4>}</header>}{a.value && <b className="ui-value">{say(a.value)}</b>}<Kids nodes={n.kids} /></section>
    case 'stat': return <section className={`ui-card stat${t}`}><span><Icon name={a.icon} size={16} />{say(a.label ?? a.title)}</span><b className="ui-value">{say(a.value)}</b>{a.note && <small>{say(a.note)}</small>}</section>
    case 'note': return <aside className={`ui-note${t}`}><Icon name={a.icon ?? (t === ' warn' || t === ' bad' ? 'warning' : t === ' good' ? 'check' : 'idea')} /><div>{a.title && <strong>{say(a.title)}</strong>}<Kids nodes={n.kids} /></div></aside>
    case 'more': return <details className="ui-more"><summary>{say(a.title) || 'Devamı'}<ChevronDown size={17} /></summary><div><Kids nodes={n.kids} /></div></details>
    case 'tabs': return <Tabs n={n} />
    case 'tab': return <Kids nodes={n.kids} />
    case 'if': return safe(() => calc((a.test ?? a.when ?? '0').replace(/^\{(.*)\}$/, '$1'), vars), 0) ? <Kids nodes={n.kids} /> : null
    case 'bars': return <Bars n={n} />
    case 'chart': return <Graph n={n} />
    case 'flow': return <Flow n={n} />
    case 'steps': case 'timeline':
      return <figure className="ui-fig">{a.title && <figcaption>{say(a.title)}</figcaption>}<ol className={`ui-${n.tag}`}>{rowsOf(n.kids).map((r, i) => <li key={i}>{n.tag === 'steps' && <b>{i + 1}</b>}<div><strong><In text={say(r[0])} /></strong>{r.slice(1).filter(Boolean).map((x, k) => <p key={k}><In text={say(x)} /></p>)}</div></li>)}</ol></figure>
    case 'checklist': return <Checklist n={n} />
    case 'slider': case 'stepper': {
      const value = vars[a.name] ?? 0, min = safe(() => number(a.min ?? '0'), 0), max = Math.max(safe(() => number(a.max ?? '100'), 100), min), step = Math.abs(safe(() => number(a.step ?? '1'), 1)) || 1
      const put = (v: number) => set(a.name, Math.min(max, Math.max(min, Math.round(v * 1e6) / 1e6)))
      const label = a.label ?? a.name
      if (n.tag === 'slider') return <label className="ui-slider"><span>{label}<b>{fmt(value)}{a.unit ? ` ${a.unit}` : ''}</b></span><input type="range" min={min} max={max} step={step} value={value} style={{ '--p': `${((value - min) / (max - min || 1)) * 100}%` } as React.CSSProperties} onChange={(e) => put(+e.target.value)} /></label>
      return <div className="ui-step" role="group" aria-label={label}><span>{label}</span><button aria-label="Azalt" disabled={value <= min} onClick={() => put(value - step)}><Minus size={16} /></button><b aria-live="polite">{fmt(value)}{a.unit ? ` ${a.unit}` : ''}</b><button aria-label="Artır" disabled={value >= max} onClick={() => put(value + step)}><Plus size={16} /></button></div>
    }
    case 'switch': return <label className="ui-switch"><span>{a.label ?? a.name}</span><input type="checkbox" role="switch" checked={!!vars[a.name]} onChange={(e) => set(a.name, +e.target.checked)} /></label>
    case 'choice': return <div className="ui-choice" role="group" aria-label={a.label ?? a.name}><span>{a.label}</span><div>{(controls([n]).list[0]?.options ?? []).map(([l, v], i) => <button key={i} aria-pressed={vars[a.name] === v} onClick={() => set(a.name, v)}>{l}</button>)}</div></div>
    case 'ask': {
      // The button says exactly what will be sent.
      const q = fill(n.kids.filter((k) => typeof k === 'string').join(' ') || a.text || '', vars).replace(/\s+/g, ' ').trim()
      return q && ask ? <button className="ui-ask" onClick={() => ask(q)}>{q}<ArrowRight size={16} /></button> : null
    }
    case 'lab': return a.open ? <div className="ui-lab wait" /> : <Lab key={n.kids.join('')} title={say(a.title)} body={n.kids.join('\n')} vars={vars} />
    default: return null
  }
}

const In = ({ text }: { text: string }) => (/[*`$[_]/.test(text) ? <Markdown text={text} /> : <>{text}</>)

function Tabs({ n }: { n: Exclude<Node, string> }) {
  const [at, setAt] = useState(0)
  const tabs = n.kids.filter((k) => typeof k !== 'string' && k.tag === 'tab') as Exclude<Node, string>[]
  const i = Math.min(at, tabs.length - 1)
  if (!tabs.length) return <Kids nodes={n.kids} />
  return (
    <section className="ui-tabs">
      <div role="tablist" onKeyDown={(e) => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (d) { const to = (i + d + tabs.length) % tabs.length; setAt(to); (e.currentTarget.children[to] as HTMLElement).focus() } }}>{tabs.map((t, k) => <button key={k} role="tab" tabIndex={k === i ? 0 : -1} aria-selected={k === i} onClick={() => setAt(k)}><Icon name={t.attrs.icon} size={16} />{t.attrs.title ?? k + 1}</button>)}</div>
      <div role="tabpanel" key={i} className="ui-panel"><Kids nodes={tabs[i].kids} /></div>
    </section>
  )
}

function data(n: Exclude<Node, string>, vars: Vars): InfoItem[] {
  return rowsOf(n.kids).flatMap((r) => {
    const [title, v] = r.length > 1 ? r : r[0].split(/:\s*(?=[^:]*$)/)
    const value = safe(() => number(v ?? '', vars), NaN)
    return Number.isFinite(value) ? [{ title: fill(title.replace(/\*\*/g, ''), vars), value, unit: n.attrs.unit ?? v?.match(/[\d.,]\s*([%₺$€£]|\p{L}+)$/u)?.[1], detail: r[2] }] : []
  }).slice(0, 60)
}

function Bars({ n }: { n: Exclude<Node, string> }) {
  const { vars } = useContext(Ctx)
  const items = data(n, vars)
  const top = safe(() => number(n.attrs.max ?? ''), 0) || Math.max(...items.map((i) => Math.abs(i.value!)), 1e-9)
  if (!items.length) return null
  return (
    <figure className="ui-fig">
      {n.attrs.title && <figcaption>{fill(n.attrs.title, vars)}</figcaption>}
      <ul className="ui-bars">{items.map((i, k) => <li key={k} className={tone(i.detail)}><span>{i.title}<b>{i.unit === '%' ? `%${fmt(i.value!)}` : `${fmt(i.value!)}${i.unit ? ` ${i.unit}` : ''}`}</b></span><div><i style={{ width: `${Math.min((Math.abs(i.value!) / top) * 100, 100)}%` }} /></div></li>)}</ul>
      {n.attrs.note && <small>{fill(n.attrs.note, vars)}</small>}
    </figure>
  )
}

function Graph({ n }: { n: Exclude<Node, string> }) {
  const { vars } = useContext(Ctx)
  const a = n.attrs
  let items = data(n, vars)
  if (a.formula && a.x) {
    const from = safe(() => number(a.from ?? '0', vars), 0), to = safe(() => number(a.to ?? '10', vars), 10)
    const count = Math.min(Math.max(Math.round(to - from), 1), 24)
    items = Array.from({ length: count + 1 }, (_, i) => { const x = from + ((to - from) * i) / count; return { title: fmt(x), value: safe(() => calc(a.formula, { ...vars, [a.x]: x }), 0), unit: a.unit } })
  }
  if (!items.length) return null
  return (
    <figure className="ui-fig">
      {a.title && <figcaption>{fill(a.title, vars)}</figcaption>}
      {a.type === 'pie' ? <Pie items={items} /> : <Chart items={items} line={a.type !== 'column' && a.type !== 'bar'} />}
      {a.note && <small>{fill(a.note, vars)}</small>}
    </figure>
  )
}

/** What leads to what. A line is a box; boxes side by side are divided by ||. "*" makes one stand out. */
function Flow({ n }: { n: Exclude<Node, string> }) {
  const { vars } = useContext(Ctx)
  const lines = n.kids.filter((k) => typeof k === 'string').join('\n').split('\n').map((l) => l.trim().replace(/^(?:[-•]|\d+[.)])\s+/, '')).filter((l) => l && !/^(->|→|↓|⇅|\|)+$/.test(l))
  const Arrow = ArrowDown
  return (
    <figure className="ui-fig ui-flow">
      {n.attrs.title && <figcaption>{fill(n.attrs.title, vars)}</figcaption>}
      {lines.map((l, i) => (
        <div key={i}>
          {i > 0 && <Arrow size={18} aria-hidden />}
          <div className="ui-flow-row">
            {l.split('||').map((b, k) => {
              const [head, text, icon] = b.split('|').map((x) => x.trim())
              const key = /^\*(?!\*)/.test(head)
              return <div key={k} className={key ? 'ui-box key' : 'ui-box'}><Icon name={icon} size={20} /><strong>{fill(head.replace(/^\*(?!\*)\s*/, '').replace(/\*\*/g, ''), vars)}</strong>{text && <p><In text={fill(text, vars)} /></p>}</div>
            })}
          </div>
        </div>
      ))}
    </figure>
  )
}

function Checklist({ n }: { n: Exclude<Node, string> }) {
  const { vars } = useContext(Ctx)
  const [done, setDone] = useState<number[]>([])
  const rows = rowsOf(n.kids).map((r) => [r[0].replace(/^\[[ x]?\]\s*/i, ''), ...r.slice(1)])
  return (
    <figure className="ui-fig">
      <figcaption>{fill(n.attrs.title ?? '', vars)}<small>{done.length} / {rows.length}</small></figcaption>
      <ul className="ui-check">{rows.map((r, i) => <li key={i}><label><input type="checkbox" checked={done.includes(i)} onChange={() => setDone(done.includes(i) ? done.filter((x) => x !== i) : [...done, i])} /><span><In text={fill(r[0], vars)} />{r[1] && <small><In text={fill(r.slice(1).join(' '), vars)} /></small>}</span></label></li>)}</ul>
    </figure>
  )
}
