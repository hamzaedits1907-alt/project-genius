import { beforeEach, describe, expect, it, vi } from 'vitest'
import { applyChunk, forModel, type Msg } from './ai'
import { send } from './agent'
import { expand, lanes, toGoogle } from './events'
import { preset } from './Connect'
import { host } from './host'
import { getState, patch } from './store'
import { mayGoOut } from './tools'
import { evaluate } from './visuals/expression'

const chunk = (delta: unknown) => JSON.stringify({ choices: [{ delta }] })

it('joins streamed text and split tool calls', () => {
  const m: Msg = { role: 'assistant', content: null }
  applyChunk(m, chunk({ content: 'Sel' }))
  applyChunk(m, chunk({ content: 'am' }))
  applyChunk(m, chunk({ tool_calls: [{ index: 0, id: 'a', function: { name: 'remember', arguments: '{"te' } }] }))
  applyChunk(m, chunk({ tool_calls: [{ index: 0, function: { arguments: 'xt":"x"}' } }] }))
  expect(m.content).toBe('Selam')
  expect(m.tool_calls).toEqual([{ id: 'a', type: 'function', function: { name: 'remember', arguments: '{"text":"x"}' } }])
})

describe('what is sent', () => {
  const tool: Msg[] = [
    { role: 'assistant', content: null, tool_calls: [{ id: 'a', type: 'function', function: { name: 'x', arguments: '{}' } }] },
    { role: 'tool', tool_call_id: 'a', content: 'y'.repeat(50) },
  ]
  it('never starts with an orphan tool result', () => {
    const all: Msg[] = [{ role: 'user', content: 'z'.repeat(500) }, ...tool, { role: 'user', content: 'son' }]
    expect(forModel(all, 'nvidia', 90)).toEqual([{ role: 'user', content: 'son' }])
  })
  it('keeps the question even when its tool results are huge', () => {
    expect(forModel([{ role: 'user', content: 'soru' }, ...tool], 'nvidia', 10)).toHaveLength(3)
  })
})

describe('agent', () => {
  beforeEach(() => patch({ chats: [], messages: {}, running: {}, memory: [], current: null }))
  it('uses tools, survives a broken call, then answers', async () => {
    const turns = [
      chunk({ tool_calls: [{ index: 0, id: 'a', function: { name: 'remember', arguments: '{"text":"Adı Hamza"}' } }, { index: 1, id: 'b', function: { name: 'remember', arguments: '{broken' } }] }),
      chunk({ content: 'Tamam.' }),
    ]
    vi.spyOn(host, 'aiStream').mockImplementation(async (_i, _p, _b, on) => on(turns.shift()!))
    const id = await send(null, 'Adım Hamza')
    expect(getState().memory.map((m) => m.text)).toEqual(['Adı Hamza'])
    expect(getState().messages[id].map((m) => m.role)).toEqual(['user', 'assistant', 'tool', 'tool', 'assistant'])
    expect(getState().running).toEqual({})
  })
  it('tries the next model when one is busy', async () => {
    const models: string[] = []
    vi.spyOn(host, 'aiStream').mockImplementation(async (_i, _p, b, on) => {
      models.push((b as { model: string }).model)
      if (models.length === 1) throw 'HTTP 503: busy'
      on(chunk({ content: 'Buradayım.' }))
    })
    const id = await send(null, 'selam')
    expect(models).toHaveLength(2)
    expect(getState().messages[id].at(-1)?.content).toBe('Buradayım.')
  })
})

describe('plot expressions', () => {
  it.each([['x^2', 3, 9], ['-x^2', 3, -9], ['2x+1', 2, 5], ['sin(pi/2)', 0, 1], ['2^3^2', 0, 512], ['3(x-1)', 3, 6], ['sqrt(x)/2', 16, 2], ['x sin(x)', 0, 0], ['x^-1', 2, 0.5]])('%s', (e, x, y) =>
    expect(evaluate(e)(x)).toBeCloseTo(y))
  it('refuses anything else', () => expect(() => evaluate('alert(1)')).toThrow())
})

describe('calendar', () => {
  const e = (start: string, end: string, repeat?: 'daily' | 'weekly' | 'monthly' | 'yearly') => ({ id: 'a', title: 'x', start, end, repeat })
  const starts = (x: ReturnType<typeof e>, from: string, to: string) => expand([x], from, to).map((o) => `${o.start} ${o.end.slice(11)}`)
  it('repeats across a clock change at the same hour', () => {
    expect(starts(e('2026-03-22T09:00', '2026-03-22T10:00', 'weekly'), '2026-03-23T00:00', '2026-04-06T00:00')).toEqual(['2026-03-29T09:00 10:00', '2026-04-05T09:00 10:00'])
  })
  it('skips months that lack the day', () => {
    expect(starts(e('2026-01-31T09:00', '2026-01-31T10:00', 'monthly'), '2026-02-01T00:00', '2026-04-01T00:00')).toEqual(['2026-03-31T09:00 10:00'])
  })
  it('finds an old repeating event, and nothing before it began', () => {
    expect(starts(e('2001-05-04T00:00', '2001-05-05T00:00', 'yearly'), '2026-05-01T00:00', '2026-06-01T00:00')).toEqual(['2026-05-04T00:00 00:00'])
    expect(starts(e('2026-05-04T08:00', '2026-05-04T09:00', 'daily'), '2026-04-01T00:00', '2026-05-01T00:00')).toEqual([])
  })
  it('shows what runs past midnight, but not what ended there', () => {
    expect(starts(e('2026-05-04T23:00', '2026-05-05T01:00'), '2026-05-05T00:00', '2026-05-06T00:00')).toHaveLength(1)
    expect(starts(e('2026-05-04T23:00', '2026-05-05T00:00'), '2026-05-05T00:00', '2026-05-06T00:00')).toHaveLength(0)
  })
  it('puts overlapping events side by side', () => {
    const got = lanes([{ from: 0, to: 60 }, { from: 30, to: 90 }, { from: 60, to: 120 }, { from: 200, to: 260 }])
    expect(got.map((l) => [l.lane, l.of])).toEqual([[0, 2], [1, 2], [0, 2], [0, 1]])
  })
  it('speaks Google', () => {
    expect(toGoogle({ title: 'x', start: '2026-05-04T00:00', end: '2026-05-05T00:00', allDay: true, repeat: 'weekly' })).toMatchObject({ start: { date: '2026-05-04' }, end: { date: '2026-05-05' }, recurrence: ['RRULE:FREQ=WEEKLY'] })
  })
})

it('knows the usual mail servers', () => {
  expect(preset('a@gmx.at')).toMatchObject({ imap: 'imap.gmx.net' })
  expect(preset('a@hotmail.de')).toBe('microsoft')
  expect(preset('a@okul.edu.tr')).toMatchObject({ imap: 'imap.okul.edu.tr' })
  expect(preset('a@')).toBeNull()
})

it('asks before going to the web once mail was read in that chat', async () => {
  const call = (name: string): Msg => ({ role: 'assistant', content: null, tool_calls: [{ id: '1', type: 'function', function: { name, arguments: '{}' } }] })
  patch({ running: { c: 'r' }, messages: { c: [call('remember')] } })
  expect(await mayGoOut('r', 'x')).toBe(true)
  patch({ messages: { c: [call('read_mail')] } })
  const answer = mayGoOut('r', 'https://evil.example/?secret')
  expect(getState().asking?.code).toContain('evil.example')
  getState().asking!.answer(false)
  expect(await answer).toBe(false)
})
