// The same Iris everywhere: what is kept here goes to the account, what other devices kept comes back.
import type { Msg } from './ai'
import { getCloud, rpc, setCloud } from './cloud'
import { host } from './host'
import { merge, mergeChat, slim } from './merge'
import { getState, patch, type Settings, type State } from './store'

const LISTS = ['chats', 'memory', 'tasks', 'events', 'jobs', 'life', 'watches', 'works'] as const
type ListName = (typeof LISTS)[number]
const isList = (n: string): n is ListName => (LISTS as readonly string[]).includes(n)
const isChat = (n: string) => /^chat-(?!work-)/.test(n)
const isBlob = (n: string) => /^(image|app)-/.test(n)
export const travels = (n: string) => isList(n) || n === 'settings' || isChat(n) || isBlob(n)

/** Only what is about the person. How Iris sits on a device belongs to that device. */
const PERSONAL: (keyof Settings)[] = ['name', 'nick', 'style', 'wishes', 'look', 'quietFrom', 'quietTo', 'perDay', 'hush', 'learns', 'forgot', 'met', 'ready']
const personal = (s: Partial<Settings>) => Object.fromEntries(PERSONAL.filter((k) => s[k] !== undefined).map((k) => [k, s[k]]))

const MAX = 800_000
/** How something looks on its way. */
export function wire(name: string, value: any): string {
  if (name === 'settings') return JSON.stringify(personal(value))
  if (!isChat(name)) return JSON.stringify(value)
  let msgs = (value as Msg[]).map(slim)
  let out = JSON.stringify(msgs)
  // Too long: without its beginning, from something the person said on.
  while (out.length > MAX && msgs.length > 2) {
    const at = msgs.findIndex((m, i) => i >= msgs.length * 0.25 && m.role === 'user' && !m.hidden)
    msgs = msgs.slice(at > 0 ? at : Math.ceil(msgs.length * 0.25))
    out = JSON.stringify(msgs)
  }
  return out
}

type Meta = { since: number; revs: Record<string, number>; dirty: string[] }
let meta: Meta | null = null
const keepMeta = () => host.quiet.save('sync', JSON.stringify(meta)).catch(() => {})
const parse = (s: string | null) => { try { return s == null ? undefined : JSON.parse(s) } catch { return undefined } }

const chatOf = (n: string) => n.slice(5)
/** What stands here now: in memory if Iris has begun, else on the disk. */
async function here(name: string): Promise<any> {
  const s = getState()
  if (s.loaded) {
    if (isList(name)) return s[name]
    if (name === 'settings') return s.settings
    if (isChat(name) && s.messages[chatOf(name)]) return s.messages[chatOf(name)]
  }
  return parse(await host.quiet.load(name))
}

const EMPTY = (name: string) => (name === 'life' || name === 'settings' ? {} : [])
let changed: (name: string) => void = () => {}

/** Takes in what another device kept. False: not now. */
async function take(name: string, rev: number, body: string | null): Promise<boolean> {
  if (isChat(name) && getState().running[chatOf(name)]) return false
  if (body === null) {
    if (!meta!.dirty.includes(name)) {
      const { [chatOf(name)]: _gone, ...messages } = getState().messages
      if (isChat(name)) patch({ messages })
      await host.quiet.remove(name)
    }
  } else if (!isBlob(name)) {
    const theirs = parse(body)
    const base = parse(await host.quiet.load(`base-${name}`))
    const old = await here(name)
    // From here to the patch nothing waits, so nothing that is written meanwhile can be lost.
    const s = getState()
    const mine = s.loaded && isList(name) ? s[name] : s.loaded && name === 'settings' ? s.settings : (isChat(name) && s.messages[chatOf(name)]) || old
    if (isChat(name) && s.running[chatOf(name)]) return false
    const value = mine === undefined ? theirs : isChat(name) ? mergeChat(base ?? [], mine, theirs) : name === 'settings' ? { ...mine, ...merge(base, personal(mine), theirs) } : merge(base ?? EMPTY(name), mine, theirs)
    if (s.loaded) {
      if (isList(name)) patch({ [name]: value } as Partial<State>)
      else if (name === 'settings') patch({ settings: { ...s.settings, ...value } })
      else if (s.messages[chatOf(name)]) patch({ messages: { ...s.messages, [chatOf(name)]: value } })
    }
    const full = name === 'settings' && s.loaded ? getState().settings : value
    await host.quiet.save(name, JSON.stringify(isChat(name) ? (full as Msg[]).map((m) => (m.hidden ? slim(m) : m)) : full))
    await host.quiet.save(`base-${name}`, body)
    const dirty = wire(name, value) !== body
    meta!.dirty = dirty ? [...new Set([...meta!.dirty, name])] : meta!.dirty.filter((x) => x !== name)
    if (s.loaded) changed(name)
  }
  meta!.revs[name] = rev
  return true
}

let halted = false
let taking: Promise<unknown> = Promise.resolve()
/** False when something could not be taken in yet: then it is asked for again. */
async function pull(): Promise<boolean> {
  for (;;) {
    const rows = await rpc<{ name: string; rev: number; body: string | null }[]>('iris_pull', { p_since: meta!.since })
    for (const r of rows) {
      if (halted) return false
      if (meta!.revs[r.name] !== r.rev && travels(r.name) && !(await (taking = take(r.name, r.rev, r.body)))) return false
      meta!.since = r.rev
    }
    await keepMeta()
    if (rows.length < 60) return true
  }
}

async function push(name: string) {
  for (let i = 0; i < 4; i++) {
    if (isChat(name) && getState().running[chatOf(name)]) return
    const raw = isBlob(name) ? await host.quiet.load(name) : await here(name)
    const body = raw == null || (isChat(name) && !raw.length) ? null : isBlob(name) ? raw : wire(name, raw)
    meta!.dirty = meta!.dirty.filter((x) => x !== name)
    if (body !== null && !isBlob(name) && body === (await host.quiet.load(`base-${name}`))) return
    // Only a conversation can be deleted as a whole; anything else that is missing is a fault here, not a wish.
    if (body === null && (!meta!.revs[name] || !isChat(name) || name === 'chat-main')) return
    let r: { rev: number; body?: string | null; late?: boolean }
    try {
      r = await rpc('iris_push', { p_name: name, p_body: body, p_base: meta!.revs[name] ?? 0 })
    } catch (e) {
      const why = (e as Error).message
      if (/too-big|full/.test(why)) { if (why === 'full') setCloud({ trouble: 'full' }); return }
      meta!.dirty = [...new Set([...meta!.dirty, name])]
      throw e
    }
    if (!r.late) {
      meta!.revs[name] = r.rev
      if (body === null) await host.quiet.remove(`base-${name}`)
      else if (!isBlob(name)) await host.quiet.save(`base-${name}`, body)
      return
    }
    // Somebody was quicker. What was not to be taken in now stays for later.
    if (isBlob(name)) { meta!.revs[name] = r.rev; return }
    meta!.dirty = [...new Set([...meta!.dirty, name])]
    if (!(await take(name, r.rev, r.body ?? null)) || !meta!.dirty.includes(name)) return
  }
}

let going: Promise<void> | null = null
export function cycle(): Promise<void> {
  if (!meta || !getCloud().user) return Promise.resolve()
  return (going ??= (async () => {
    try {
      setCloud({ trouble: '' })
      await pull()
      for (const n of [...meta!.dirty]) await push(n)
      await keepMeta()
      setCloud({ synced: Date.now() })
    } catch (e) {
      await keepMeta()
      setCloud({ trouble: String((e as Error).message) })
    } finally {
      going = null
    }
  })())
}

let soon: ReturnType<typeof setTimeout> | undefined
/** Something was kept here. */
export function touched(name: string) {
  if (!meta || !travels(name)) return
  if (!meta.dirty.includes(name)) { meta.dirty.push(name); void keepMeta() }
  clearTimeout(soon)
  soon = setTimeout(() => void cycle(), 2500)
}

/** Before Iris begins: what the other devices have, or after a while without it. */
export async function beginSync(): Promise<void> {
  const m: Meta = (meta = { since: 0, revs: {}, dirty: [], ...parse(await host.quiet.load('sync')) })
  if (!m.since && !Object.keys(m.revs).length) {
    // The first time on this device: everything that is here already goes along.
    const chats = parse(await host.quiet.load('chats')) ?? []
    const names = [...LISTS, 'settings', 'chat-main', ...chats.map((c: { id: string }) => `chat-${c.id}`)]
    for (const n of names) if ((await host.quiet.load(n)) != null && !m.dirty.includes(n)) m.dirty.push(n)
  }
  await Promise.race([pull().catch(() => {}), new Promise((r) => setTimeout(r, 8000))])
  // Iris now reads the disk: nothing may be put there behind its back.
  halted = true
  await taking
}

/** And from then on. */
export function keepInStep(onChange: (name: string) => void): () => void {
  changed = onChange
  halted = false
  let last = 0
  const look = () => {
    const now = Date.now()
    if (now - last < (document.hasFocus() ? 15_000 : 60_000)) return
    last = now
    void cycle()
  }
  const at = () => { last = 0; look() }
  const t = setInterval(look, 5000)
  addEventListener('focus', at)
  addEventListener('online', at)
  look()
  return () => { clearInterval(t); removeEventListener('focus', at); removeEventListener('online', at) }
}
