// Two devices changed the same thing: what both know (base), what stands here and what stands there become one.
import type { Msg } from './ai'

type Any = any
const same = (a: Any, b: Any) => a === b || JSON.stringify(a) === JSON.stringify(b)
const isObj = (v: Any): v is Record<string, Any> => !!v && typeof v === 'object' && !Array.isArray(v)
const withIds = (v: Any[]) => v.every((x) => isObj(x) && typeof x.id === 'string')

export function merge(base: Any, mine: Any, theirs: Any): Any {
  if (same(mine, theirs) || same(theirs, base)) return mine
  if (same(mine, base)) return theirs
  if (Array.isArray(mine) && Array.isArray(theirs)) {
    const b: Any[] = Array.isArray(base) ? base : []
    if (withIds(mine) && withIds(theirs)) {
      const find = (l: Any[], id: string) => l.find((x) => x.id === id)
      const known = new Set(theirs.map((x) => x.id))
      const out: Any[] = []
      for (const t of theirs) {
        const [m, o] = [find(mine, t.id), find(b, t.id)]
        // Gone here, and over there nothing happened to it since: it stays gone.
        if (m) out.push(merge(o, m, t))
        else if (!o || !same(o, t)) out.push(t)
      }
      const here = mine.filter((m) => !known.has(m.id) && !(find(b, m.id) && same(find(b, m.id), m)))
      // New things stay at the end of the list they were put at.
      const firstKnown = mine.findIndex((m) => known.has(m.id))
      const front = here.filter((m) => mine.indexOf(m) < firstKnown)
      return [...front, ...out, ...here.filter((m) => !front.includes(m))]
    }
    const has = (l: Any[], x: Any) => l.some((y) => same(x, y))
    return [...mine.filter((x) => has(theirs, x) || !has(b, x)), ...theirs.filter((x) => !has(mine, x) && !has(b, x))]
  }
  if (isObj(mine) && isObj(theirs)) {
    const o = isObj(base) ? base : {}
    const out: Record<string, Any> = {}
    for (const k of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
      const v = k in mine ? (k in theirs ? merge(o[k], mine[k], theirs[k]) : same(mine[k], o[k]) ? undefined : mine[k]) : same(theirs[k], o[k]) ? undefined : theirs[k]
      if (v !== undefined) out[k] = v
    }
    return out
  }
  return typeof mine === 'number' && typeof theirs === 'number' ? Math.max(mine, theirs) : theirs
}

/** How a message travels: without its pictures, which are far too big. */
export const slim = (m: Msg): Msg =>
  m.hidden ? { ...m, seen: undefined, content: Array.isArray(m.content) ? '[screen picture, no longer available]' : m.content }
  : Array.isArray(m.content) ? { ...m, content: m.content.map((p) => (p.type === 'image_url' ? { type: 'text' as const, text: '[resim] ' } : p)) } : m

/** A conversation only grows: what both have, then what was said there, then what was said here. */
export function mergeChat(base: Msg[], mine: Msg[], theirs: Msg[]): Msg[] {
  const k = (m: Msg) => JSON.stringify(slim(m))
  const [b, m, t] = [base.map(k), mine.map(k), theirs.map(k)]
  if (!mine.length || !theirs.length) return mine.length ? mine : theirs
  // A long one travels without its beginning.
  const head = t[0] === m[0] ? 0 : Math.max(m.indexOf(t[0]), 0)
  const theirHead = head || t[0] === m[0] ? 0 : Math.max(t.indexOf(m[0]), 0)
  const M = mine.slice(head), T = theirs.slice(theirHead), mk = m.slice(head), tk = t.slice(theirHead)
  let p = 0
  while (p < mk.length && p < tk.length && mk[p] === tk[p]) p++
  const before = head ? mine.slice(0, head) : theirs.slice(0, theirHead)
  const mineTail = M.slice(p), theirTail = T.slice(p)
  if (!mineTail.length || !theirTail.length) {
    // One of them is only further on, or took its last words back.
    const tail = mineTail.length ? mineTail : theirTail
    const tailKeys = (mineTail.length ? mk : tk).slice(p)
    const takenBack = tailKeys.length > 0 && tailKeys.every((x) => b.includes(x))
    return [...before, ...M.slice(0, p), ...(takenBack ? [] : tail)]
  }
  // Both went on from something that was rewritten on one side: what both had before is not said twice.
  const old = new Set(b)
  const tailT = theirTail.filter((_, i) => !old.has(tk[p + i])), tailM = mineTail.filter((_, i) => !old.has(mk[p + i]))
  return whole([...before, ...M.slice(0, p), ...tailT, ...tailM])
}

/** A tool result without its call, or a call without its result, would break the conversation. */
function whole(msgs: Msg[]): Msg[] {
  const results = new Set(msgs.flatMap((m) => (m.role === 'tool' ? [m.tool_call_id] : [])))
  const calls = new Set(msgs.flatMap((m) => (m.tool_calls?.every((c) => results.has(c.id)) ? m.tool_calls.map((c) => c.id) : [])))
  return msgs.filter((m) => (m.role === 'tool' ? calls.has(m.tool_call_id!) : !m.tool_calls || m.tool_calls.every((c) => calls.has(c.id))))
}
