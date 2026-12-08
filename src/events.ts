import { host } from './host'
import { getState, patch, saveEvents } from './store'

/** Times are local wall-clock text like 2026-12-08T18:00, so they compare as text and survive a clock change. All-day events run from midnight to midnight. */
export type Event = { id: string; title: string; start: string; end: string; allDay?: boolean; place?: string; notes?: string; repeat?: Repeat }
export type Repeat = 'daily' | 'weekly' | 'monthly' | 'yearly'
/** seriesId is the saved event this one is an occurrence of; task: it comes from the plan. */
export type Shown = Event & { seriesId: string; task?: boolean }

const two = (n: number) => String(n).padStart(2, '0')
export const day = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
export const stamp = (d: Date) => `${day(d)}T${two(d.getHours())}:${two(d.getMinutes())}`
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes())
export const weekStart = (d: Date) => addDays(new Date(d.getFullYear(), d.getMonth(), d.getDate()), -((d.getDay() + 6) % 7))

/** Wall-clock length, so an event that crosses a clock change keeps its hours. */
const wall = (s: string) => Date.parse(s + 'Z')

function nth(start: Date, repeat: Repeat, n: number): Date | null {
  if (repeat === 'daily') return addDays(start, n)
  if (repeat === 'weekly') return addDays(start, 7 * n)
  const months = repeat === 'monthly' ? n : 12 * n
  const d = new Date(start.getFullYear(), start.getMonth() + months, start.getDate(), start.getHours(), start.getMinutes())
  return d.getDate() === start.getDate() ? d : null // there is no 31 April
}

/** Every occurrence that overlaps from..to. */
export function expand(events: Event[], from: string, to: string): Shown[] {
  const out: Shown[] = []
  for (const e of events) {
    const length = wall(e.end) - wall(e.start)
    const first = new Date(e.start)
    // Jump close to the range: an old daily event must not be counted from its first day.
    const step = { daily: 1, weekly: 7, monthly: 31, yearly: 366 }[e.repeat ?? 'daily'] * 86_400_000
    const skip = e.repeat ? Math.max(0, Math.floor((wall(from) - length - wall(e.start)) / step) - 1) : 0
    for (let n = skip; ; n++) {
      const d = e.repeat ? nth(first, e.repeat, n) : first
      if (d) {
        const start = stamp(d)
        if (start >= to) break
        const end = new Date(wall(start) + length).toISOString().slice(0, 16)
        if (end > from || start >= from) out.push({ ...e, id: n ? `${e.id}@${n}` : e.id, seriesId: e.id, start, end })
      }
      if (!e.repeat) break
    }
  }
  return out.sort((a, b) => a.start.localeCompare(b.start))
}

/** Puts things that overlap side by side: lane is which column, of is how many columns. */
export function lanes<T extends { from: number; to: number }>(items: T[]): (T & { lane: number; of: number })[] {
  const out: (T & { lane: number; of: number })[] = []
  let group: typeof out = []
  let ends: number[] = []
  const close = () => {
    group.forEach((g) => (g.of = ends.length))
    group = []
    ends = []
  }
  for (const i of [...items].sort((a, b) => a.from - b.from || b.to - a.to)) {
    if (ends.every((e) => e <= i.from)) close()
    const free = ends.findIndex((e) => e <= i.from)
    const lane = free < 0 ? ends.length : free
    ends[lane] = Math.max(i.to, i.from + 30) // a short one is drawn half an hour tall
    const placed = { ...i, lane, of: 1 }
    group.push(placed)
    out.push(placed)
  }
  close()
  return out
}

// ---------------------------------------------------------------- Google

type GoogleTime = { date?: string; dateTime?: string }
type GoogleEvent = { id: string; status?: string; summary?: string; location?: string; description?: string; recurringEventId?: string; start: GoogleTime; end: GoogleTime }

const fromGoogle = (t: GoogleTime) => (t.date ? `${t.date}T00:00` : stamp(new Date(t.dateTime!)))

export function toGoogle(e: Omit<Event, 'id'>) {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  // The unused kind is set to null, or Google refuses to turn an all-day event into a timed one.
  const at = (s: string) => (e.allDay ? { date: s.slice(0, 10), dateTime: null, timeZone: null } : { date: null, dateTime: `${s}:00`, timeZone })
  return { summary: e.title, ...(e.place != null && { location: e.place }), ...(e.notes != null && { description: e.notes }), start: at(e.start), end: at(e.end), ...(e.repeat ? { recurrence: [`RRULE:FREQ=${e.repeat.toUpperCase()}`] } : {}) }
}

async function googleEvents(from: string, to: string): Promise<Shown[]> {
  const items: GoogleEvent[] = []
  let pageToken = ''
  do {
    const r = await host.googleCalendar<{ items?: GoogleEvent[]; nextPageToken?: string }>('GET', null, {
      timeMin: new Date(from).toISOString(), timeMax: new Date(to).toISOString(), singleEvents: 'true', orderBy: 'startTime', maxResults: '250', ...(pageToken ? { pageToken } : {}),
    })
    items.push(...(r.items ?? []))
    pageToken = r.nextPageToken ?? ''
  } while (pageToken)
  return items.filter((g) => g.status !== 'cancelled').map((g) => ({
    id: g.id, seriesId: g.id, title: g.summary ?? '(Başlıksız)', start: fromGoogle(g.start), end: fromGoogle(g.end), allDay: !!g.start.date, place: g.location, notes: g.description,
  }))
}

// ---------------------------------------------------------------- whichever calendar is chosen

const google = () => getState().settings.calendar === 'google'
const changed = () => patch({ calendarVersion: getState().calendarVersion + 1 })

export async function eventsBetween(from: string, to: string): Promise<Shown[]> {
  if (google()) return googleEvents(from, to)
  const { events, tasks } = getState()
  const planned: Event[] = tasks.filter((t) => t.due && !t.done).map((t) => {
    const due = new Date(t.due!)
    return { id: t.id, title: t.title, start: stamp(due), end: stamp(new Date(+due + 30 * 60_000)) }
  })
  return [...expand(events, from, to), ...expand(planned, from, to).map((e) => ({ ...e, task: true }))].sort((a, b) => a.start.localeCompare(b.start))
}

/** What is wrong with it, or nothing. */
export function problem(e: Omit<Event, 'id'>): string {
  if (!e.title.trim()) return 'Başlık yaz.'
  if (![e.start, e.end].every((s) => /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(s) && !isNaN(wall(s)))) return 'Tarih ya da saat eksik.'
  if (e.end <= e.start) return 'Bitiş, başlangıçtan sonra olmalı.'
  return ''
}

/** Without an id it is new. */
export async function saveEvent(e: Omit<Event, 'id'> & { id?: string }) {
  const wrong = problem(e)
  if (wrong) throw new Error(wrong)
  if (google()) await host.googleCalendar(e.id ? 'PATCH' : 'POST', e.id ?? null, undefined, toGoogle(e))
  else {
    const { events } = getState()
    const id = e.id ?? crypto.randomUUID().slice(0, 8)
    saveEvents([...events.filter((x) => x.id !== id), { ...e, id }])
  }
  changed()
}

export async function deleteEvent(id: string) {
  if (google()) await host.googleCalendar('DELETE', id)
  else saveEvents(getState().events.filter((e) => e.id !== id))
  changed()
}
