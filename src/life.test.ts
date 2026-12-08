import { beforeEach, expect, it, vi } from 'vitest'
import { forModel } from './ai'
import { digest } from './feed'
import { host } from './host'
import { addExam, answered, count, dueCards, focusTick, keep, levelAt, mark, needs, saveLife, startFocus, streak, studyPlan, today } from './life'
import { getState, patch } from './store'

beforeEach(() => {
  vi.spyOn(host, 'save').mockResolvedValue()
  vi.spyOn(host, 'notify').mockResolvedValue()
  patch({ tasks: [], focus: null })
  saveLife({ cards: [], exams: [], goals: [], days: {}, wear: '' })
})
const life = () => getState().life

it('a wrong question comes back, later each time it is known', () => {
  keep('2+2?', '4', 'Matematik')
  keep(' 2+2? ', '4', 'Matematik')
  expect(dueCards(life())).toHaveLength(1)
  const id = life().cards[0].id
  answered(id, true, new Date(2026, 11, 8))
  expect(life().cards[0]).toMatchObject({ box: 1, due: '2026-12-09' })
  answered(id, true, new Date(2026, 11, 9))
  expect(life().cards[0].due).toBe('2026-12-12')
  answered(id, false, new Date(2026, 11, 12))
  expect(life().cards[0]).toMatchObject({ box: 0, due: '2026-12-12' })
})
it('spreads an exam over the days before it and never on or after it', () => {
  const now = new Date(2026, 11, 8, 12)
  for (const [date, topics] of [['2026-12-20', ['a', 'b', 'c']], ['2026-12-10', ['a', 'b', 'c', 'd', 'e']], ['2026-12-09', []], ['2026-12-08', ['a']], ['2026-12-01', ['a']]] as const) {
    const plan = studyPlan('Mat', date, [...topics], now)
    for (const t of plan) { expect(new Date(t.due) < new Date(`${date}T00:00`)).toBe(true); expect(new Date(t.due) > now).toBe(true) }
    for (const t of topics) if (date > '2026-12-09') expect(plan.some((x) => x.title.includes(`: ${t},`))).toBe(true)
  }
  expect(studyPlan('Mat', '2026-12-08', ['a'], now)).toEqual([])
  const soon = new Date(Date.now() + 9 * 86_400_000).toISOString().slice(0, 10)
  expect(addExam('Mat', soon, ['a'])).toBeGreaterThan(1)
  expect(getState().tasks.every((t) => t.exam === life().exams[0].id)).toBe(true)
})
it('counts days in a row, also over a change of clocks', () => {
  expect(streak(['2026-10-24', '2026-10-25', '2026-10-26'], new Date(2026, 9, 27, 0, 30))).toBe(3)
  expect(streak(['2026-12-06', '2026-12-08'], new Date(2026, 11, 8))).toBe(1)
  expect(streak([], new Date())).toBe(0)
})
it('marks a habit once and a goal upwards', () => {
  saveLife({ goals: [{ id: 'h', title: 'x', count: 0, marks: [] }, { id: 'g', title: 'y', target: 5, count: 0, marks: [] }] })
  mark('h'); mark('g'); mark('g'); mark('g', -9)
  expect(life().goals).toMatchObject([{ marks: [today()] }, { count: 0 }])
  mark('h')
  expect(life().goals[0].marks).toEqual([])
})
it('a focus time that runs out counts and says so', () => {
  startFocus(25)
  focusTick(Date.now() + 26 * 60_000)
  expect(getState().focus).toBeNull()
  expect(life().days[today()].focus).toBe(25)
  expect(host.notify).toHaveBeenCalledWith('Mola zamanı', expect.anything())
  count({ tasks: -3 })
  expect(life().days[today()].tasks).toBe(0)
})
it('levels', () => { for (let n = 1; n < 20; n++) expect(levelAt(needs(n))).toBe(n) })
it('tells the island everything without failing', () => expect(digest(getState())).toMatchObject({ cards: 0, level: 1, ask: null }))
it('files and what was read out reach the model, nothing unknown does', () => {
  const m = forModel([{ role: 'user', content: 'özetle', files: [{ name: 'a.pdf', text: 'HÜCRE' }] }, { role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:' } }, { type: 'text', text: 'çöz' }], seen: 'x+1=2' }], 'nvidia') as any[]
  expect(m[0]).toEqual({ role: 'user', content: expect.stringContaining('HÜCRE') })
  expect(m[1]).toEqual({ role: 'user', content: expect.stringContaining('x+1=2') })
})
