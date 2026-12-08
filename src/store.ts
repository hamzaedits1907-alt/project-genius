import { useSyncExternalStore } from 'react'
import { textOf, type Msg, type ProviderId } from './ai'
import type { Event } from './events'
import { addDays, day } from './events'
import { host, type Account } from './host'
import type { Focus, Life } from './life'
import { askPhone } from './phone'

export type Memory = { id: string; text: string; at: number; kind?: 'sen' | 'insanlar' | 'sevdikleri' | 'planlar' | 'olanlar' }
export type Task = { id: string; title: string; due?: string; done?: boolean; notified?: boolean; /** It belongs to an exam's plan. */ exam?: string }
export type Chat = { id: string; title: string; at: number; pinned?: boolean; workshop?: boolean }
/** Something Iris does by itself at a time: asked for by the person, or its own idea. */
export type Job = { id: string; at: string; about: string; repeat?: 'daily' | 'weekdays' | 'weekly'; own?: boolean; tries?: number }
/** Something Iris does in the background. Its id is also that of its conversation. */
export type Work = { id: string; title: string; goal: string; state: 'queued' | 'running' | 'waiting' | 'done' | 'failed' | 'stopped'; at: number; ended?: number; result?: string; plan?: string[]; done?: number; resumed?: number }
/** Something Iris keeps an eye on: a page or a search, every so many minutes. */
export type Watch = { id: string; what: string; url?: string; query?: string; every: number; below?: number; above?: number; next: number; looked?: number; print?: string; seen: { at: number; value: string; number: number | null }[]; fails?: number; paused?: boolean; at: number }
/** What Iris wants to say by itself, as soon as it is a good moment. */
export type News = { text: string; work?: string; watch?: string }
export type Rule = 'allow' | 'ask' | 'block'
/** How Iris behaves on its own. */
export type Own = { quietFrom: string; quietTo: string; perDay: number; hush: string[]; rules: { browser: Rule; mail: Rule; calendar: Rule; documents: Rule; programs?: Rule }; programs?: Record<string, 'allow'>; phone: string; phoneYes: boolean; habitAt: number; /** Notes things about the person by itself. */ learns: boolean; learned: number; forgot?: string[]; wishes: string; sites: Record<string, 'allow' | 'block'>; mailWatch: boolean; met: boolean; nick: string; look: 'kor' | 'altin' | 'gul' | 'buz'; rail: boolean; /** Sites they signed in to in Iris's browser. */ links?: string[]; pulse: number; pulsePrint: string }
export type Settings = Own & { name: string; provider: ProviderId; model: string; screen: 'ask' | 'always' | 'off'; style: string; ready: boolean; mail: Account; calendar: Account; calendarView: 'day' | 'week' | 'month'; background: boolean; autostart: boolean; toldHidden: boolean; proactive: boolean; unread: number; own: string; voice: string; voiceAllowed: boolean; /** The island at the top, the little one on the desktop, and listening for its name. */ island: boolean; pet: boolean; wake: boolean }
export type Ask = { title: string; detail?: string; code?: string; removed?: string; added?: string; yes: string; allow?: 'filesAllowed' | 'mailAllowed'; image?: string; /** Offers to open Iris's browser. */ browser?: boolean; /** A third button, and what it does besides yes. */ always?: string; onAlways?: () => void }
export type Asking = Ask & { answer: (yes: boolean, always?: boolean) => void }
export type View = 'chat' | 'mail' | 'calendar' | 'school' | 'you' | 'memory' | 'plan' | 'settings'

export type Meet = {
  code: string
  called: string
  friends: { id: string; name: string; here: boolean }[]
  asks: { id: string; name: string }[]
  guests: { id: number; name: string; note: string; wear: string }[]
  away: { id: number; name: string; state: string; reply: string }[]
}
export type State = {
  loaded: boolean
  view: View
  chats: Chat[]
  current: string | null
  messages: Record<string, Msg[]>
  /** Chats being answered: chat id -> request id. */
  running: Record<string, string>
  errors: Record<string, string>
  asking: Asking | null
  /** What jobs in the background want to know, by job. */
  asks: Record<string, Asking>
  /** Said while Iris was working, not heard yet. */
  pending: Record<string, string[]>
  works: Work[]
  watches: Watch[]
  news: News[]
  /** The job that has the browser. */
  browsing: { by: string; url: string; title: string; /** The person has taken it over. */ held?: boolean } | null
  /** Text to put into the message box. */
  draft: string
  filesAllowed: boolean
  mailAllowed: boolean
  memory: Memory[]
  tasks: Task[]
  jobs: Job[]
  talking: boolean
  /** It was called by its name: the talk ends by itself. */
  woken: boolean
  voiceNow: { mode: string; heard: string; said: string } | null
  /** Friends and visits, as the server last told. */
  meet: Meet | null
  /** Why it cannot listen for its name. */
  wakeBad: string
  events: Event[]
  calendarVersion: number
  life: Life
  focus: Focus | null
  /** The film of their day or week is being shown. */
  film: 'day' | 'week' | null
  /** Cards are being gone over, big. */
  review: boolean
  settings: Settings
  workspace: string | null
  workshopOpen: boolean
  wsVersion: number
}

const EMPTY_LIFE: Life = { cards: [], exams: [], goals: [], days: {}, wear: '' }

let state: State = {
  meet: null, loaded: false, view: 'chat', chats: [], current: 'main', messages: {}, running: {}, errors: {}, asking: null, asks: {}, pending: {}, works: [], watches: [], news: [], browsing: null, draft: '', filesAllowed: false, mailAllowed: false, memory: [], tasks: [], jobs: [], talking: false, woken: false, voiceNow: null, wakeBad: '', events: [], calendarVersion: 0, life: EMPTY_LIFE, focus: null, film: null, review: false,
  settings: { quietFrom: '22:30', quietTo: '08:00', perDay: 3, hush: [], rules: { browser: 'ask', mail: 'ask', calendar: 'allow', documents: 'allow' }, wishes: '', sites: {}, mailWatch: false, met: false, nick: '', look: 'kor', rail: true, pulse: 0, pulsePrint: '', phone: '', phoneYes: false, habitAt: 0, learns: true, learned: 0, name: '', provider: 'nvidia', model: 'nvidia/nemotron-3.5-super-vl-120b-a12b', screen: 'ask', style: '', ready: false, mail: 'iris', calendar: 'iris', calendarView: 'week', background: true, autostart: true, toldHidden: false, proactive: true, unread: 0, own: '', voice: 'Kore', voiceAllowed: false, island: true, pet: true, wake: false },
  workspace: null, workshopOpen: false, wsVersion: 0,
}
const listeners = new Set<() => void>()

/** The one conversation that never ends: Iris itself. */
export const MAIN = 'main'
export const isWork = (id: string | null): id is string => !!id?.startsWith('work-')

export const getState = () => state
export function patch(p: Partial<State>) {
  state = { ...state, ...p }
  listeners.forEach((l) => l())
}
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => void listeners.delete(l)
}
export const useIris = <T,>(pick: (s: State) => T): T => useSyncExternalStore(subscribe, () => pick(state))

async function read<T>(name: string, fallback: T): Promise<T> {
  const raw = await host.load(name)
  if (raw == null) return fallback
  try {
    return JSON.parse(raw)
  } catch {
    await host.save(`${name}-broken`, raw) // keep it: the next save would overwrite it
    return fallback
  }
}
export const write = (name: string, v: unknown) => void host.save(name, JSON.stringify(v)).catch((e) => console.error('save', name, e))

const EVENING = 'The evening: how their day was, in one minute of reading at most. Look at what stands under "Their day" and their calendar. Name one thing that went well, one thing for tomorrow (look at the calendar), and end with one warm question about their day. Three or four sentences, no list. Nothing happened today at all: just the question.'

export async function init() {
  const [chats, memory, tasks, events, settings, workspace, jobs, all, works, watches, news, life] = await Promise.all([
    read<Chat[]>('chats', []), read<Memory[]>('memory', []), read<Task[]>('tasks', []), read<Event[]>('events', []), read<Partial<Settings>>('settings', {}), host.workspace(),
    read<Job[]>('jobs', [{ id: 'sabah', at: `${day(addDays(new Date(), 1))}T08:30`, repeat: 'daily', about: 'Good morning message: today in their calendar, their tasks, and anything you know matters to them today. If you know where they live, the weather. Nothing at all today: stay quiet.' }]),
    read<Msg[]>(`chat-${MAIN}`, []), read<Work[]>('works', []), read<Watch[]>('watches', []), read<News[]>('news', []), read<Partial<Life> | null>('life', null),
  ])
  // The endless conversation opens with its newest part; the rest is kept, as words only, to be remembered.
  const at = all.length > 600 ? all.findIndex((m, i) => i >= all.length - 500 && m.role === 'user' && !m.hidden) : 0
  const main = all.slice(Math.max(at, 0))
  if (at > 0) {
    const old = await read<Msg[]>('archive-main', [])
    const words = all.slice(0, at).filter((m) => !m.hidden && !m.wake && m.role !== 'tool' && textOf(m)).map((m): Msg => ({ role: m.role, content: textOf(m), ...(m.at ? { at: m.at } : {}) }))
    await host.save('archive-main', JSON.stringify([...old, ...words]))
    await host.save(`chat-${MAIN}`, JSON.stringify(main))
  }
  // Once: the evening and the week's film.
  if (!life) {
    const now = new Date()
    jobs.push(
      { id: 'aksam', at: `${day(now)}T21:00`, repeat: 'daily', about: EVENING },
      { id: 'film', at: `${day(addDays(now, (7 - now.getDay()) % 7))}T19:00`, repeat: 'weekly', about: 'Haftanın filmi' },
    )
    write('jobs', jobs)
    write('life', EMPTY_LIFE)
  }
  patch({ life: { ...EMPTY_LIFE, ...life }, works, watches, news, messages: { [MAIN]: main }, jobs, chats, memory, tasks, events, workspace, settings: { ...state.settings, ...settings }, loaded: true })
}

export const saveMemory = (memory: Memory[]) => (patch({ memory }), write('memory', memory))
export const saveTasks = (tasks: Task[]) => (patch({ tasks }), write('tasks', tasks))
export const saveJobs = (jobs: Job[]) => (patch({ jobs }), write('jobs', jobs))
export const saveEvents = (events: Event[]) => (patch({ events }), write('events', events))
export const saveSettings = (s: Partial<Settings>) => (patch({ settings: { ...state.settings, ...s } }), write('settings', state.settings))
export const saveWorks = (works: Work[]) => (patch({ works }), write('works', works))
export const saveWatches = (watches: Watch[]) => (patch({ watches }), write('watches', watches))
export const saveNews = (news: News[]) => (patch({ news }), write('news', news))
export const say = (n: News) => saveNews([...state.news, n])
const saveChats = (chats: Chat[]) => (patch({ chats }), write('chats', chats))

export async function loadMessages(id: string): Promise<Msg[]> {
  if (!state.messages[id]) {
    const msgs = await read<Msg[]>(`chat-${id}`, [])
    if (!state.messages[id]) patch({ messages: { ...state.messages, [id]: msgs } })
  }
  return state.messages[id]
}

export async function openChat(id: string | null) {
  if (id) await loadMessages(id)
  if (id === MAIN && state.settings.unread) saveSettings({ unread: 0 })
  patch({ current: id, view: 'chat', workshopOpen: !!state.chats.find((c) => c.id === id)?.workshop })
}

export function newChat(title: string): string {
  const id = crypto.randomUUID()
  saveChats([{ id, title: title.slice(0, 60) || 'Yeni konuşma', at: Date.now(), workshop: state.workshopOpen || undefined }, ...state.chats])
  patch({ messages: { ...state.messages, [id]: [] } })
  return id
}
export const editChat = (id: string, p: Partial<Chat>) => saveChats(state.chats.map((c) => (c.id === id ? { ...c, ...p } : c)))

export function deleteChat(id: string) {
  const { [id]: gone, ...messages } = state.messages
  patch({ messages, current: state.current === id ? MAIN : state.current })
  saveChats(state.chats.filter((c) => c.id !== id))
  // Pictures Iris made for it go too.
  for (const p of (gone ?? []).flatMap((m) => textOf(m).match(/\[(image|app)-[\w-]+\]/g) ?? [])) void host.remove(p.slice(1, -1))
  void host.remove(`chat-${id}`)
}

export function setMessages(id: string, msgs: Msg[], keep = true) {
  if (id !== MAIN && ![...state.chats, ...state.works].some((c) => c.id === id)) return // deleted while it was being answered
  patch({ messages: { ...state.messages, [id]: msgs } })
  // Pictures of the screen are not kept on disk.
  if (keep) write(`chat-${id}`, msgs.map((m) => (m.hidden ? { ...m, seen: undefined, content: '[screen picture, no longer available]' } : m)))
}

/** Nothing has to be seen first to answer it. */
export const plainAsk = (a: Ask) => !a.code && a.added == null && a.removed == null && !a.image && !a.browser

/** Asks the person. In a conversation: there, one question at a time; Stop answers no. For a job in the background the question waits until they come. */
export function approve(a: Ask, by = ''): Promise<boolean> {
  if (a.allow && state[a.allow]) return Promise.resolve(true)
  const work = isWork(by)
  const mark = (to: Work['state']) => saveWorks(state.works.map((w) => (w.id === by && (w.state === 'running' || w.state === 'waiting') ? { ...w, state: to } : w)))
  if (work) {
    state.asks[by]?.answer(false)
    mark('waiting')
    void host.notify(state.works.find((w) => w.id === by)?.title ?? 'Iris', a.title).catch(() => {})
  } else {
    state.asking?.answer(false)
    // A plain question can be answered on the island.
    if (!plainAsk(a) || !state.settings.island) void host.showMain().catch(() => {})
    else void host.userBusy().then((b) => { if (b) void host.showMain() }).catch(() => {})
  }
  return new Promise((resolve) => {
    const asking: Asking = {
      ...a,
      answer: (yes, always) => {
        if (work) {
          const { [by]: _gone, ...asks } = state.asks
          patch({ asks })
          mark('running')
        } else patch({ asking: null })
        if (always && a.allow) patch({ [a.allow]: true })
        if (always) a.onAlways?.()
        resolve(yes)
      },
    }
    patch(work ? { asks: { ...state.asks, [by]: asking } } : { view: 'chat', asking })
    if (work) void askPhone(by, asking, state.works.find((w) => w.id === by)?.title ?? 'Iris')
  })
}
