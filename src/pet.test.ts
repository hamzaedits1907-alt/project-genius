import { expect, it } from 'vitest'
import { HALF, Pet, type Mood, type World } from './pet'

// Always the same chance, so a failure can be found again.
const dice = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32 }
const calm: Mood = { busy: false, voice: false, music: false, note: false, night: false }
const screen: World = { l: 0, t: 0, r: 1920, b: 1040, ledge: null }

it('can never be broken: thrown, buried, woken, with screens and windows that come and go', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const r = dice(seed * 7919)
    const p = new Pet(r)
    let w: World = { ...screen }
    let mood = { ...calm }
    const odd = [NaN, Infinity, -Infinity, 0, -1e9, 1e9]
    for (let i = 0; i < 12_000; i++) {
      if (r() < 0.004) w = { l: 0, t: 0, r: 800 + r() * 3000, b: 600 + r() * 1500, ledge: null }
      if (r() < 0.02) w = { ...w, ledge: r() < 0.3 ? null : { l: r() * 2000 - 300, r: r() * 3000, t: r() * 1400 - 100 } }
      if (r() < 0.002) p.step(1 / 60, { l: odd[(r() * 6) | 0], t: 0, r: odd[(r() * 6) | 0], b: odd[(r() * 6) | 0], ledge: null }, mood)
      if (r() < 0.01) mood = { busy: r() < 0.3, voice: r() < 0.2, music: r() < 0.3, note: r() < 0.3, night: r() < 0.5, focus: r() < 0.2, hold: r() < 0.1 }
      if (r() < 0.01) p.grab()
      if (r() < 0.1) p.drag(r() < 0.1 ? odd[(r() * 6) | 0] : r() * 4000 - 1000, r() < 0.1 ? odd[(r() * 6) | 0] : r() * 4000 - 1000)
      if (r() < 0.03) p.drop(r() < 0.2 ? odd[(r() * 6) | 0] : r() * 9000 - 4500, r() < 0.2 ? odd[(r() * 6) | 0] : r() * 9000 - 4500)
      if (r() < 0.005) p.react((['pat', 'cheer', 'sleep', 'wake', 'eat'] as const)[(r() * 5) | 0])
      if (r() < 0.004) p.lead(r() < 0.3 ? [] : Array.from({ length: 1 + ((r() * 8) | 0) }, () => Array.from({ length: 4 }, () => (r() < 0.05 ? odd[(r() * 6) | 0] : r() * 4000 - 500))), w)
      if (r() < 0.002) p.away = !p.away
      if (r() < 0.001) p.x = NaN
      if (r() < 0.001) p.vy = Infinity
      p.step(r() < 0.01 ? odd[(r() * 6) | 0] : r() < 0.02 ? 5 : 1 / 60, w, mood)
      if (p.mode !== 'held' || i % 7 === 0) p.step(1 / 60, w, mood)
      const at = `seed ${seed} step ${i} ${p.mode} ${p.x} ${p.y}`
      if (!p.out && !(p.x >= w.l + HALF - 0.01 && p.x <= w.r - HALF + 0.01 && p.y >= w.t && p.y <= w.b + 0.01)) throw new Error(at)
      if (p.t > 305 || !Number.isFinite(p.vx + p.vy + p.t)) throw new Error(at)
    }
    p.away = false
    // Left alone, it comes to rest on something.
    for (let i = 0; i < 60 * 130; i++) p.step(1 / 60, w, calm)
    expect(['held', 'listen', 'think']).not.toContain(p.mode)
  }
})

it('lives: does many things by itself and never hangs in the air', () => {
  const p = new Pet(dice(5))
  const w = { ...screen, ledge: { l: 500, r: 1300, t: 400 } }
  const seen = new Set<string>()
  let perched = 0
  for (let i = 0; i < 60 * 900; i++) {
    p.step(1 / 60, w, calm)
    seen.add(p.mode)
    if (p.perch) perched++
    if (!['jump', 'fall'].includes(p.mode)) expect(p.y === w.b || p.y === 400).toBe(true)
  }
  for (const m of ['idle', 'walk', 'sit', 'look', 'jump', 'land', 'sleep']) expect(seen).toContain(m)
  expect(perched).toBeGreaterThan(60)
})

it('feels what goes on', () => {
  const p = new Pet(dice(9))
  const run = (s: number, m: Partial<Mood> = {}, w = screen) => { for (let i = 0; i < s * 60; i++) p.step(1 / 60, w, { ...calm, ...m }) }
  run(1)
  run(1, { busy: true })
  expect(p.mode).toBe('think')
  run(0.5)
  expect(p.mode).toBe('cheer')
  run(1, { voice: true })
  run(3, { voice: true })
  expect(p.mode).toBe('listen')
  run(0.5, { note: true })
  expect(p.mode).toBe('wave')
  run(6, { note: true })
  expect(p.mode).not.toBe('wave')
  p.grab(); p.drag(900, 300); p.drop(0, 0)
  run(2)
  expect(p.y).toBe(screen.b)
  run(1, { focus: true })
  run(1, { focus: true })
  expect(p.mode).toBe('read')
  run(0.5)
  // Shows something on the screen, then comes down.
  p.lead([[300, 200, 400, 240], [1700, 600, 1910, 640]], screen)
  run(4)
  expect(p.mode).toBe('point')
  expect([Math.round(p.x), Math.round(p.y)]).toEqual([446, 268])
  run(8)
  expect(Math.round(p.x)).toBe(1654)
  p.lead([], screen)
  run(3)
  expect(p.y).toBe(screen.b)
  // Standing on a window that goes away: it falls.
  const on = { ...screen, ledge: { l: 600, r: 1200, t: 500 } }
  p.grab(); p.drag(900, 420); p.drop(0, 0)
  run(1.2, {}, on)
  expect(p.y).toBe(500)
  run(0.1)
  expect(p.mode).toBe('fall')
})

it('goes to a friend and comes home', () => {
  const p = new Pet(dice(3))
  const run = (s: number) => { for (let i = 0; i < s * 60; i++) p.step(1 / 60, screen, calm) }
  run(1)
  p.away = true
  run(20)
  expect(p.x).toBe(screen.r + 120)
  p.away = false
  run(3)
  expect(p.out).toBe(false)
  expect(p.x).toBeLessThan(screen.r - HALF)
})
