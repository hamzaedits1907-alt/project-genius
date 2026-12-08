// What the island and the little one hear from the main window, and what they ask of it.
import { emit, emitTo, listen, type UnlistenFn } from '@tauri-apps/api/event'
import { addDays, expand, stamp } from './events'
import { daysTo, dueCards, levelAt, today, xp, type Focus } from './life'
import { plainAsk, type State } from './store'

export type Feed = {
  name: string
  busy: boolean
  work: { title: string; done: number; of: number } | null
  ask: { title: string; detail: string; yes: string; /** It can be answered right there. */ plain: boolean } | null
  voice: { mode: string; heard: string; said: string } | null
  focus: Focus | null
  next: { title: string; start: string } | null
  exam: { title: string; days: number } | null
  tasks: { id: string; title: string }[]
  habits: { id: string; title: string; done: boolean }[]
  cards: number
  level: number
  wear: string
  /** Someone's little one is here with a note. */
  guest: { id: number; name: string; note: string; wear: string } | null
  /** It is at a friend's. */
  away: boolean
  /** It is home again and has something to tell. */
  home: { id: number; name: string; reply: string } | null
}
export const NO_FEED: Feed = { name: 'Iris', busy: false, work: null, ask: null, voice: null, focus: null, next: null, exam: null, tasks: [], habits: [], cards: 0, level: 1, wear: '', guest: null, away: false, home: null }

/** What the windows outside can ask for. */
export type Do =
  | { do: 'ask'; text: string; shown?: string; look?: boolean }
  | { do: 'given'; text: string; shown: string; given: { name: string; images: string[]; text: string } }
  | { do: 'answer'; yes: boolean }
  | { do: 'task' | 'habit'; id: string }
  | { do: 'focus'; minutes: number }
  | { do: 'reply'; id: number; text: string }
  | { do: 'home'; id: number }
  | { do: 'stop' | 'voice' | 'review' }
  | { do: 'hide'; what: 'pet' | 'island' }
export const please = (d: Do) => void emitTo('main', 'iris-do', d)
/** What became of a question asked out there. */
export type Reply = { asked: string; text: string; done: boolean }

export function digest(s: State, now = new Date()): Feed {
  const w = s.works.find((x) => x.state === 'running')
  const a = s.asking ?? Object.values(s.asks)[0]
  const next = s.settings.calendar === 'iris' ? expand(s.events, stamp(now), stamp(addDays(now, 1))).find((e) => !e.allDay && e.start > stamp(now)) : undefined
  const exam = s.life.exams.find((e) => daysTo(e.date, now) >= 0)
  const soon = stamp(addDays(now, 1)).slice(0, 10)
  return {
    name: s.settings.nick || 'Iris',
    busy: Object.keys(s.running).some((id) => !id.startsWith('work-')),
    work: w ? { title: w.title, done: w.done ?? 0, of: w.plan?.length ?? 0 } : null,
    ask: a ? { title: a.title, detail: (a.detail ?? '').slice(0, 200), yes: a.yes, plain: plainAsk(a) } : null,
    voice: s.talking ? s.voiceNow : null,
    focus: s.focus,
    next: next ? { title: next.title, start: next.start } : null,
    exam: exam ? { title: exam.title, days: daysTo(exam.date, now) } : null,
    tasks: s.tasks.filter((t) => !t.done && (!t.due || stamp(new Date(t.due)).slice(0, 10) < soon)).sort((x, y) => (x.due ?? '9').localeCompare(y.due ?? '9')).slice(0, 3).map((t) => ({ id: t.id, title: t.title })),
    habits: s.life.goals.filter((g) => !g.target).slice(0, 5).map((g) => ({ id: g.id, title: g.title, done: g.marks.includes(today(now)) })),
    cards: dueCards(s.life, today(now)).length,
    level: levelAt(xp(s.life)),
    wear: s.life.wear,
    guest: s.meet?.guests[0] ?? null,
    away: !!s.meet?.away.some((a) => a.state !== 'back'),
    home: s.meet?.away.find((a) => a.state === 'back') ?? null,
  }
}

export function feed(hear: (f: Feed) => void): Promise<UnlistenFn> {
  const off = listen<Feed>('iris-feed', ({ payload }) => hear(payload))
  void off.then(() => emit('iris-hello'))
  return off
}
