// Answers that are more than text: markdown with a few tags in it. This file reads them; Ui.tsx draws them.

export const TAGS = ['grid', 'card', 'stat', 'bars', 'chart', 'flow', 'steps', 'timeline', 'checklist', 'tabs', 'tab', 'more', 'note', 'slider', 'stepper', 'switch', 'choice', 'let', 'if', 'ask', 'lab'] as const
export type Tag = (typeof TAGS)[number]
export type Node = string | { tag: Tag; attrs: Record<string, string>; kids: Node[] }
export type Vars = Record<string, number>

const ALT = TAGS.join('|')
const VOID = /^(slider|stepper|switch|let|stat)$/
const FENCE = new RegExp('```\\w*\\s*\\n(?=\\s*<(?:' + ALT + ')\\b)([\\s\\S]*?)(?:```|$)', 'gi')
const TOKEN = new RegExp('```[\\s\\S]*?(?:```|$)|`[^`\\n]*`|<(\\/?)(' + ALT + ')(?=[\\s/>])((?:"[^"]*"|\'[^\']*\'|\\{[^}]*\\}|[^>"\'{])*)>', 'gi')

const dedent = (s: string) => {
  const by = Math.min(...s.split('\n').slice(1).filter((l) => l.trim()).map((l) => l.match(/^ */)![0].length), 99)
  return s.split('\n').map((l, i) => (i ? l.slice(Math.min(by, l.match(/^ */)![0].length)) : l)).join('\n')
}

/** `live`: still being written, so the end may be half a tag. Whatever is open at the end counts as closed. */
export function readUi(text: string, live = false): Node[] {
  let src = text.replace(FENCE, '$1')
  if (live) src = src.replace(/<\/?(?:[a-z]+(?:\s[^>]*)?)?$/i, '')
  const root: Node[] = []
  const stack: { tag: Tag | ''; kids: Node[] }[] = [{ tag: '', kids: root }]
  const top = () => stack.at(-1)!
  const write = (s: string) => {
    const t = top()
    if (typeof t.kids.at(-1) === 'string') t.kids[t.kids.length - 1] += s
    else if (s.trim()) t.kids.push(s)
  }
  let at = 0
  for (const m of src.matchAll(TOKEN)) {
    write(src.slice(at, m.index))
    at = m.index + m[0].length
    if (!m[2]) { write(m[0]); continue }
    const tag = m[2].toLowerCase() as Tag
    if (m[1]) {
      const open = stack.findLastIndex((s) => s.tag === tag)
      if (open > 0) stack.length = open
      continue
    }
    if (tag === 'tab' && top().tag === 'tab') stack.pop()
    const attrs: Record<string, string> = {}
    for (const a of m[3].matchAll(/([\w-]+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|\{([^}]*)\}|([^\s"'>/]+)))?/g)) attrs[a[1].toLowerCase()] = a[2] ?? a[3] ?? a[4] ?? a[5] ?? 'true'
    const node = { tag, attrs, kids: [] as Node[] }
    top().kids.push(node)
    if (!VOID.test(tag) && !/\/\s*$/.test(m[3])) stack.push(node)
  }
  write(src.slice(at))
  // Not finished yet: what needs all of itself waits.
  for (const n of stack.slice(1)) (n as { attrs?: Record<string, string> }).attrs!.open = live ? '1' : ''
  const tidy = (list: Node[]): Node[] => list.map((n) => (typeof n === 'string' ? n : { ...n, kids: tidy(n.kids).map((k) => (typeof k === 'string' ? dedent(k) : k)) }))
  return tidy(root)
}

/** What it says without the tags, for notifications, the voice and the clipboard. */
export const plain = (text: string) => {
  const say = (list: Node[]): string => list.map((n) => {
    if (typeof n === 'string') return n.trim().replace(/ *\| */g, ': ')
    const a = n.attrs
    if (n.tag === 'stat') return `${a.label ?? ''}: ${a.value ?? ''}`
    if (/^(slider|stepper|switch|choice|let|ask|lab)$/.test(n.tag)) return ''
    return [a.title, say(n.kids)].filter(Boolean).join('\n')
  }).filter(Boolean).join('\n\n')
  return new RegExp(`<(${ALT})[\\s/>]`, 'i').test(text) ? say(readUi(text)) : text
}

/** Lines of a tag: "Title | second | third". */
export const rowsOf = (kids: Node[]): string[][] =>
  kids.filter((k) => typeof k === 'string').join('\n').split('\n').map((l) => l.trim().replace(/^(?:[-*•]|\d+[.)])\s+/, '')).filter((l) => l && !/^\|?[\s:|-]+\|?$/.test(l))
    .map((l) => l.replace(/^\||\|$/g, '').split('|').map((c) => c.trim()))

const FN: Record<string, (...n: number[]) => number> = {
  min: Math.min, max: Math.max, abs: Math.abs, sqrt: Math.sqrt, pow: Math.pow, floor: Math.floor, ceil: Math.ceil, sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, atan2: Math.atan2, tanh: Math.tanh, hypot: Math.hypot, exp: Math.exp, ln: Math.log, log: Math.log10, sign: Math.sign,
  mod: (a, b) => ((a % b) + b) % b,
  round: (n, d = 0) => Math.round(n * 10 ** d) / 10 ** d,
  if: (c, a, b = 0) => (c ? a : b),
}
type F = (v: Vars) => number
const made = new Map<string, F>()
/** A sum the model wrote. A parser of its own: what a model writes is never run as code. */
export function compile(source: string): F {
  const old = made.get(source)
  if (old) return old
  const t = source.replace(/\bMath\./g, '').match(/\d+(?:\.\d+)?(?:e-?\d+)?|[\p{L}_][\p{L}\p{N}_]*|<=|>=|={2,3}|!={1,2}|&&|\|\||\*\*|\S/gu) ?? []
  let i = 0
  const fail = (): never => { throw new Error(`cannot read "${source}"`) }
  const eat = (...x: string[]) => (x.includes(t[i]) ? t[i++] : '')
  const level = (ops: string[], next: () => F, f: (op: string, a: number, b: number) => number) => (): F => {
    let a = next()
    for (let op; (op = eat(...ops)); ) {
      const l = a, o = op
      // "20%" at the end of something is a share
      if (o === '%' && !/^[\p{L}\d(]/u.test(t[i] ?? '')) { a = (v) => l(v) / 100; continue }
      const r = next()
      a = (v) => f(o, l(v), r(v))
    }
    return a
  }
  const atom = (): F => {
    const x = t[i++] ?? fail()
    if (x === '(') { const f = whole(); return eat(')') ? f : fail() }
    if (/^\d/.test(x)) { const n = Number(x); return () => n }
    if (t[i] === '(') {
      const name = x.toLowerCase()
      if (!Object.hasOwn(FN, name)) fail()
      i++
      const args = [whole()]
      while (eat(',', ';')) args.push(whole())
      return eat(')') ? (v) => FN[name](...args.map((f) => f(v))) : fail()
    }
    if (!/^[\p{L}_]/u.test(x)) fail()
    return (v) => (Object.hasOwn(v, x) ? v[x] : /^pi$/i.test(x) || x === 'π' ? Math.PI : x === 'true' ? 1 : x === 'false' ? 0 : fail())
  }
  const power = (): F => { const a = atom(); if (!eat('^', '**')) return a; const b = unary(); return (v) => a(v) ** b(v) }
  const unary = (): F => { if (eat('-', '−')) { const a = unary(); return (v) => -a(v) } if (eat('!')) { const a = unary(); return (v) => +!a(v) } eat('+'); return power() }
  const product = level(['*', '/', '×', '÷', '·', '%'], unary, (o, a, b) => (o === '/' || o === '÷' ? a / b : o === '%' ? a % b : a * b))
  const sum = level(['+', '-', '−'], product, (o, a, b) => (o === '+' ? a + b : a - b))
  const compare = level(['<', '>', '<=', '>=', '==', '===', '!=', '!==', '='], sum, (o, a, b) => +(o === '<' ? a < b : o === '>' ? a > b : o === '<=' ? a <= b : o === '>=' ? a >= b : o[0] === '!' ? a !== b : a === b))
  const and = level(['&&'], compare, (_, a, b) => +(!!a && !!b))
  const or = level(['||'], and, (_, a, b) => +(!!a || !!b))
  function whole(): F {
    const c = or()
    if (!eat('?')) return c
    const a = whole()
    if (!eat(':')) fail()
    const b = whole()
    return (v) => (c(v) ? a(v) : b(v))
  }
  const f = whole()
  if (i < t.length) fail()
  if (made.size > 2000) made.clear()
  made.set(source, f)
  return f
}
export const calc = (source: string, vars: Vars = {}) => compile(source)(vars)

/** Numbers as people and models write them: 7.553 and 1.250,50 are Turkish, 12.5 is not. */
export function number(s: string, vars: Vars = {}): number {
  const t = s.trim().replace(/^\{(.*)\}$/, '$1').replace(/^[₺$€£]\s*/, '')
  const m = t.match(/^(-?\d[\d.,]*)\s*(?:%|[₺$€£]|[\p{L}°/]+)?$/u)
  if (!m) return calc(t, vars)
  const n = m[1]
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(n) || /^-?\d+,\d+$/.test(n)) return Number(n.replaceAll('.', '').replace(',', '.'))
  return Number(n.replaceAll(',', ''))
}

export const fmt = (n: number) => (Number.isFinite(n) ? n.toLocaleString('tr-TR', { maximumFractionDigits: Math.abs(n) >= 1000 ? 0 : 2 }) : '–')

/** Puts the values of the sliders into a text. */
export const fill = (s: string, vars: Vars) =>
  Object.keys(vars).length
    ? s.split(/(```[\s\S]*?```|`[^`\n]*`|\$\$[\s\S]+?\$\$|\$(?!\s|\{)[^$\n{}]*\\[^$\n]*\$)/).map((p, k) => (k % 2 ? p : p.replace(/\{([^{}\n]{1,300})\}/g, (all, x) => { try { return fmt(calc(x, vars)) } catch { return all } }))).join('')
    : s

export type Control = { tag: 'slider' | 'stepper' | 'switch' | 'choice'; name: string; start: number; options: [string, number][] }
/** Everything that can be set, and what is worked out from it, in the order it stands. */
export function controls(nodes: Node[]): { list: Control[]; lets: [string, string][] } {
  const list: Control[] = [], lets: [string, string][] = []
  const walk = (ns: Node[]) => ns.forEach((n) => {
    if (typeof n === 'string') return
    const { name, value, min } = n.attrs
    if (name && n.tag === 'let') lets.push([name, value ?? '0'])
    else if (name && /^(slider|stepper|switch|choice)$/.test(n.tag)) {
      const options = n.tag === 'choice' ? rowsOf(n.kids).map((r, i): [string, number] => [r[0], safe(() => number(r[1] ?? ''), i)]) : []
      const start = n.tag === 'switch' ? +/^(true|1|on|açık)$/.test(value ?? n.attrs.on ?? '') : n.tag === 'choice' ? (options.find((o) => o[0] === value) ?? options.find((o) => o[1] === Number(value)) ?? options[0])?.[1] ?? 0 : safe(() => number(value ?? min ?? '0'), 0)
      list.push({ tag: n.tag as Control['tag'], name, start, options })
    }
    walk(n.kids)
  })
  walk(nodes)
  return { list, lets }
}

export const safe = <T,>(f: () => T, or: T): T => { try { const v = f(); return typeof v === 'number' && !Number.isFinite(v) ? or : v } catch { return or } }
