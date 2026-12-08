import { expect, it, vi } from 'vitest'
import { ask, PROVIDERS, ULTRA } from './ai'
import { host } from './host'

it('does not wait for a model that sleeps', async () => {
  vi.useFakeTimers()
  const used: string[] = []
  let wake: (e: string) => void = () => {}
  vi.spyOn(host, 'cancel').mockImplementation(async () => wake('cancelled'))
  vi.spyOn(host, 'aiStream').mockImplementation((_id, _p, body, on) => {
    used.push((body as { model: string }).model)
    if (used.length === 1) return new Promise((_, no) => { wake = no })
    on(JSON.stringify({ choices: [{ delta: { content: 'Selam' } }] }))
    return Promise.resolve()
  })
  const go = () => ask({ id: 'x', provider: 'nvidia', model: ULTRA, system: '', messages: [{ role: 'user', content: 'selam' }], tools: [], onUpdate: () => {} })
  const got = go()
  await vi.advanceTimersByTimeAsync(12_500)
  expect((await got).content).toBe('Selam')
  expect(used).toEqual([ULTRA, PROVIDERS[0].models[0]])
  // Stopped by the person: no other model is asked.
  used.length = 0
  const stopped = go().catch((e) => e.message)
  wake('cancelled')
  expect(await stopped).toBe('cancelled')
  expect(used).toHaveLength(1)
  vi.useRealTimers()
})
