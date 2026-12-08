// School and everyday life: cards to learn, exams, habits, goals, and what was done on each day.
import { addDays, day } from './events'
import { host } from './host'
import { getState, patch, saveTasks, write, type State } from './store'

export type Card = { id: string; front: string; back: string; subject: string; /** How well it sits, 0 to 5. */ box: number; /** The day it comes back. */ due: string }
export type Exam = { id: string; title: string; date: string; topics: string[] }
/** With a target it is a goal to count up to, without one a habit to mark every day. */
export type Goal = { id: string; title: string; target?: number; count: number; marks: string[] }
export type Day = { focus: number; right: number; wrong: number; tasks: number }
export type Life = { cards: Card[]; exams: Exam[]; goals: Goal[]; days: Record<string, Day>; wear: string }
/** A countdown: time to concentrate, or just a timer. */
export type Focus = { until: number; minutes: number; what: string; timer?: boolean }

const newId = () => crypto.randomUUID().slice(0, 6)
export const today = (d = new Date()) => day(d)
export const saveLife = (p: Partial<Life>) => {
  const life = { ...getState().life, ...p }
  patch({ life })
  write('life', life)
}

export const NO_DAY: Day = { focus: 0, right: 0, wrong: 0, tasks: 0 }
export function count(p: Partial<Day>, on = today()) {
  const { days } = getState().life
  const d = { ...NO_DAY, ...days[on] }
  for (const k of Object.keys(p) as (keyof Day)[]) d[k] = Math.max(0, d[k] + p[k]!)
  saveLife({ days: { ...days, [on]: d } })
}

// ---------------------------------------------------------------- cards

/** Days until a card comes back, by how well it sits. */
export const WAITS = [0, 1, 3, 7, 16, 35]
const same = (a: string, b: string) => a.trim().toLocaleLowerCase('tr') === b.trim().toLocaleLowerCase('tr')

/** A question they did not know: it comes back until it sits. */
export function keep(front: string, back: string, subject = '') {
  if (!front.trim() || !back.trim()) return
  const { cards } = getState().life
  const old = cards.find((c) => same(c.front, front))
  const next = old ? { ...old, back, box: 0, due: today() } : { id: newId(), front: front.trim(), back: back.trim(), subject: subject.trim() || 'Genel', box: 0, due: today() }
  saveLife({ cards: [...cards.filter((c) => c !== old), next] })
}

export const dueCards = (l: Life, on = today()) => l.cards.filter((c) => c.due <= on).sort((a, b) => a.due.localeCompare(b.due) || a.box - b.box)

export function answered(id: string, knew: boolean, now = new Date()) {
  const { cards } = getState().life
  saveLife({
    cards: cards.map((c) => {
      if (c.id !== id) return c
      const box = knew ? Math.min(c.box + 1, 5) : 0
      return { ...c, box, due: day(addDays(now, WAITS[box])) }
    }),
  })
  count(knew ? { right: 1 } : { wrong: 1 })
}

/** How well each subject sits, from 0 to 1. */
export function subjects(l: Life): { name: string; cards: number; sits: number }[] {
  const by = new Map<string, Card[]>()
  for (const c of l.cards) by.set(c.subject, [...(by.get(c.subject) ?? []), c])
  return [...by].map(([name, cs]) => ({ name, cards: cs.length, sits: cs.reduce((n, c) => n + c.box, 0) / (cs.length * 5) })).sort((a, b) => a.sits - b.sits)
}

// ---------------------------------------------------------------- exams

/** Spreads the subjects of an exam over the days before it: each once, then all again, and the day before everything. */
export function studyPlan(title: string, date: string, topics: string[], now = new Date(), hour = 17): { title: string; due: string }[] {
  const start = now.getHours() < hour ? now : addDays(now, 1)
  const days: Date[] = []
  for (let d = start; day(d) < date; d = addDays(d, 1)) days.push(d)
  if (!days.length) return []
  const at = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), hour).toISOString()
  const last = { title: `${title}: genel tekrar ve deneme`, due: at(days.at(-1)!) }
  const study = days.slice(0, -1)
  const list = topics.length ? topics : ['konu anlatımı', 'soru çözümü']
  // As many rounds as fit, three at most; the steps lie evenly over the days.
  const rounds = Math.max(1, Math.min(3, Math.floor(study.length / list.length)))
  const steps = ['çalış', 'soru çöz', 'tekrar et'].slice(0, rounds).flatMap((what) => list.map((t) => (topics.length ? `${title}: ${t}, ${what}` : `${title}: ${t}`)))
  return [...(study.length ? steps.map((s, i) => ({ title: s, due: at(study[Math.floor((i * study.length) / steps.length)]) })) : []), last]
}

export function addExam(title: string, date: string, topics: string[], now = new Date()): number {
  const { exams } = getState().life
  const id = newId()
  saveLife({ exams: [...exams.filter((e) => e.date >= day(addDays(now, -30))), { id, title, date, topics }].sort((a, b) => a.date.localeCompare(b.date)) })
  const plan = studyPlan(title, date, topics, now)
  saveTasks([...getState().tasks, ...plan.map((p) => ({ id: newId(), exam: id, ...p }))])
  return plan.length
}
export function removeExam(id: string) {
  saveLife({ exams: getState().life.exams.filter((e) => e.id !== id) })
  saveTasks(getState().tasks.filter((t) => t.exam !== id || t.done))
}
export const daysTo = (date: string, now = new Date()) => Math.round((Date.parse(date) - Date.parse(day(now))) / 86_400_000)

// ---------------------------------------------------------------- tasks, habits, goals

export function finishTask(id: string, done = true) {
  const { tasks } = getState()
  const t = tasks.find((x) => x.id === id)
  if (!t || !!t.done === done) return
  saveTasks(tasks.map((x) => (x.id === id ? { ...x, done } : x)))
  count({ tasks: done ? 1 : -1 })
}

export const addGoal = (title: string, target?: number) => saveLife({ goals: [...getState().life.goals, { id: newId(), title, count: 0, marks: [], ...(target ? { target } : {}) }] })

/** A habit is marked or unmarked for today, a goal counts up. */
export function mark(id: string, n = 1, on = today()) {
  saveLife({ goals: getState().life.goals.map((g) => (g.id !== id ? g : g.target ? { ...g, count: Math.max(0, g.count + n), marks: [...new Set([...g.marks, on])] } : { ...g, marks: g.marks.includes(on) ? g.marks.filter((m) => m !== on) : [...g.marks, on] })) })
}

/** Days in a row up to today. Today may still come. */
export function streak(marks: string[], now = new Date()): number {
  const has = new Set(marks)
  let n = 0
  for (let d = has.has(day(now)) ? now : addDays(now, -1); has.has(day(d)); d = addDays(d, -1)) n++
  return n
}

// ---------------------------------------------------------------- growing

export const xp = (l: Life) => Object.values(l.days).reduce((n, d) => n + d.focus + d.right * 2 + d.wrong + d.tasks * 5, 0) + l.goals.reduce((n, g) => n + g.marks.length * 4, 0)
export const levelAt = (x: number) => 1 + Math.floor(Math.sqrt(x / 40))
export const needs = (level: number) => 40 * (level - 1) ** 2
export const WEAR: { id: string; name: string; level: number }[] = [{ id: 'scarf', name: 'Atkı', level: 2 }, { id: 'beanie', name: 'Bere', level: 3 }, { id: 'specs', name: 'Gözlük', level: 4 }, { id: 'cape', name: 'Pelerin', level: 6 }, { id: 'crown', name: 'Taç', level: 10 }]

// ---------------------------------------------------------------- concentrating

export function startFocus(minutes: number, what = '', timer = false) {
  const m = Math.max(0.1, Math.min(minutes, 600))
  patch({ focus: { until: Date.now() + m * 60_000, minutes: m, what, timer } })
}
/** Ended early: what was done counts. */
export function stopFocus() {
  const f = getState().focus
  patch({ focus: null })
  if (f && !f.timer) count({ focus: Math.max(0, Math.round(f.minutes - (f.until - Date.now()) / 60_000)) })
}
export function focusTick(now = Date.now()) {
  const f = getState().focus
  if (!f || f.until > now) return
  patch({ focus: null })
  if (!f.timer) count({ focus: Math.round(f.minutes) })
  const body = f.timer ? f.what || 'Süre doldu.' : `${Math.round(f.minutes)} dakika çalıştın${f.what ? `: ${f.what}` : ''}. Kalk, su iç, uzağa bak.`
  // Late, the computer slept: nobody has to hear of it any more.
  if (now - f.until < 600_000) void host.notify(f.timer ? 'Süre doldu' : 'Mola zamanı', body).catch(() => {})
}

// ---------------------------------------------------------------- what Iris knows of it

/** For the conversation. */
export function lifeNotes(s: Pick<State, 'life' | 'focus'>, now = new Date()): string {
  const { life: l } = s
  const d = { ...NO_DAY, ...l.days[day(now)] }
  const lines = [
    ...l.exams.filter((e) => daysTo(e.date, now) >= 0).map((e) => `- Exam ${e.title} on ${e.date} (in ${daysTo(e.date, now)} days)${e.topics.length ? `, about ${e.topics.join(', ')}` : ''}`),
    ...(l.cards.length ? [`- ${l.cards.length} questions kept to learn, ${dueCards(l, day(now)).length} due today. Weakest: ${subjects(l).slice(0, 3).map((x) => x.name).join(', ')}`] : []),
    ...l.goals.map((g) => (g.target ? `- Goal [${g.id}] ${g.title}: ${g.count} of ${g.target}` : `- Habit [${g.id}] ${g.title}: ${g.marks.includes(day(now)) ? 'done today' : 'not yet today'}, ${streak(g.marks, now)} days in a row`)),
    ...(d.focus + d.right + d.wrong + d.tasks ? [`- Today: ${d.focus} minutes concentrated, ${d.right} right and ${d.wrong} wrong answers, ${d.tasks} tasks done`] : []),
    ...(s.focus ? [`- A ${s.focus.timer ? 'timer' : 'focus time'} is running, ${Math.ceil((s.focus.until - +now) / 60_000)} minutes left`] : []),
  ]
  return lines.join('\n')
}

export type Week = { from: string; to: string; days: { day: string; d: Day; marks: number }[]; sum: Day; marks: number; best: number }
/** The last n days, for the film and the evening. */
export function span(l: Life, n: number, now = new Date()): Week {
  const days = Array.from({ length: n }, (_, i) => day(addDays(now, i - n + 1))).map((d) => ({ day: d, d: { ...NO_DAY, ...l.days[d] }, marks: l.goals.filter((g) => g.marks.includes(d)).length }))
  const sum = days.reduce((a, x) => ({ focus: a.focus + x.d.focus, right: a.right + x.d.right, wrong: a.wrong + x.d.wrong, tasks: a.tasks + x.d.tasks }), NO_DAY)
  const weight = days.map((x) => x.d.focus + x.d.right * 2 + x.d.tasks * 5 + x.marks * 4)
  return { from: days[0].day, to: days.at(-1)!.day, days, sum, marks: days.reduce((a, x) => a + x.marks, 0), best: weight.indexOf(Math.max(...weight)) }
}
