import { mustLookUp, takeWritten, type Msg } from './ai'
import { describe, expect, it, vi } from 'vitest'
import { send } from './agent'
import { host } from './host'
import { decide, nextTime, tick } from './jobs'
import { Ear, firstSentence, speakable, toWav } from './sound'
import { getState, MAIN, patch, saveSettings, type Job } from './store'
import { runTool, toolSpecs } from './tools'
import { placeWords, readArt } from './visuals/artist'
import { evaluate } from './visuals/expression'
import { build, facts } from './visuals/geometry'
import { treeOf } from './visuals/Info'
import { integral } from './visuals/Plot'
import { copies } from './visuals/Scene'
import { SCENES } from './visuals/scenes'
import { SYMBOLS } from './visuals/symbols'

describe('geometry', () => {
  it('builds 3-4-5 with its right angle', () => {
    const f = build(['A = 0 0', 'B = 4 0', 'C = sss A B 5 3', 'angle A B C', 'angle B A C', 'dim A C'])
    expect(f.points.C.map((n) => +n.toFixed(9))).toEqual([4, 3])
    expect(f.items.filter((i) => i.kind === 'angle').map((i) => i.right)).toEqual([true, false])
    expect(facts(f)).toContain('angle 36,87°')
  })
  it('touches the circle at a right angle, on both sides', () => {
    const f = build(['O = 0 0', 'P = 5 0', 'T = tangent P O 3', 'U = tangent2 P O 3', 'angle O T P', 'angle O U P'])
    expect(f.items.filter((i) => i.kind === 'angle').every((i) => i.right)).toBe(true)
    expect(Math.hypot(...f.points.T)).toBeCloseTo(3)
  })
  it('closes a regular polygon', () => {
    const area = build(['A = 0 0', 'B = 2 0', 'regular A B 6']).items.find((i) => i.kind === 'area')!
    expect(area.points).toHaveLength(6)
    expect(Math.hypot(area.points[5][0], area.points[5][1])).toBeCloseTo(2)
  })
  it.each([['triangle', ['A = 0 0', 'B = 9 0', 'C = sss A B 2 3']], ['parallel', ['A = 0 0', 'B = 1 0', 'C = 0 1', 'D = 1 1', 'X = meet A B C D']], ['no point', ['seg A B']], ['not a construction', ['A = 0 0', 'explode A']]])('explains: %s', (why, steps) => expect(() => build(steps)).toThrow(new RegExp(why)))
})

describe('drawings', () => {
  it('takes out everything that could act or phone home', () => {
    const a = readArt('<svg viewBox="0 0 10 10" onload="x()"><script>alert(1)</script><image href="https://evil.example/a.png"/><rect width="5" height="5" fill="url(https://evil.example)" onclick="x()"/><a href="javascript:x()"><circle r="2"/></a><foreignObject><img src=x onerror=x()></foreignObject><style>*{background:url(https://evil.example)}</style></svg>')
    expect(a.svg).not.toMatch(/evil|script|onclick|onerror|onload|foreign|<style|<img|javascript/i)
    expect(a.svg).toContain('<rect')
  })
  it('keeps gradients, places ready-made things, and takes the words out', () => {
    const a = readArt('Here:\n```svg\n<svg viewBox="0 0 800 480"><!-- plan <text> --><rect fill="url(#g)" width="9" height="9"/><use href="#sun" x="10" y="20" width="50" height="50"/><g transform="translate(5,6)"><text x="1" y="2">Güneş & Ay</text></g></svg>\n```')
    expect(a.svg).toContain('url(#g)')
    expect(a.svg).toContain('#ffd166')
    expect(a.words).toEqual([{ x: 6, y: 8, text: 'Güneş & Ay' }])
  })
  it('saves what it can of a cut-off drawing, and says when there is none', () => {
    expect(readArt('<svg viewBox="0 0 10 10"><circle r="2"/><rect wid').svg).toContain('circle')
    expect(() => readArt('Sorry')).toThrow()
  })
  it('never lets words cover each other or leave the board', () => {
    const at = Array.from({ length: 9 }, () => ({ x: 395, y: 238 }))
    const r = placeWords(at, at.map(() => ({ w: 120, h: 26 })), 400, 240)
    for (const [i, a] of r.entries()) {
      expect(a.x >= 0 && a.y >= 0 && a.x + a.w <= 400 && a.y + a.h <= 240).toBe(true)
      for (const b of r.slice(i + 1)) expect(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h).toBe(false)
    }
  })
  it.each(Object.entries({ ...Object.fromEntries(Object.entries(SCENES).map(([k, v]) => [k, v.svg])), ...Object.fromEntries(Object.keys(SYMBOLS).map((k) => [k, `<svg><use href="#${k}"/></svg>`])) }))('%s is well made', (_n, svg) => {
    const a = readArt(svg)
    expect(new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg">${a.svg}</svg>`, 'image/svg+xml').querySelector('parsererror')).toBeNull()
  })
})

it('plots with letters and measures areas', () => {
  expect(evaluate('ax^2+b', ['a', 'b'])(3, { a: 2, b: 1 })).toBe(19)
  expect(() => evaluate('ax^2')).toThrow()
  expect(integral((x) => x * x, 0, 3)).toBeCloseTo(9)
})

it('hangs every item into the tree, even rings and misspelt parents', () => {
  const t = treeOf([{ title: 'A' }, { title: 'B', parent: 'A' }, { title: 'C', parent: 'yok' }, { title: 'D', parent: 'E' }, { title: 'E', parent: 'D' }])
  const all: string[] = []
  const walk = (n: typeof t) => { all.push(n.title); n.kids.forEach(walk) }
  walk(t)
  expect(all.sort()).toEqual(['A', 'B', 'C', 'D', 'E'])
})

it('copies 3D parts in rings', () => {
  const c = copies([{ shape: 'box', size: [1], position: [1, 0, 0], ring: [4, 2], label: 'x' }])
  expect(c).toHaveLength(4)
  expect(c[2].position[0]).toBeCloseTo(-1)
  expect(c.filter((p) => p.label)).toHaveLength(1)
})

describe('on its own', () => {
  const job = (p: Partial<Job> = {}): Job => ({ id: 'a', at: '2026-12-07T10:00', about: 'x', ...p })
  const at = (s: string) => new Date(s)
  it('waits, runs, sleeps at night and keeps to its limit', () => {
    expect(decide(job(), at('2026-12-07T09:59'), 0)).toBe('wait')
    expect(decide(job(), at('2026-12-07T10:00'), 9)).toBe('run')
    expect(decide(job({ own: true }), at('2026-12-07T23:10'), 0)).toEqual({ later: '2026-12-08T09:00' })
    expect(decide(job({ own: true }), at('2026-12-08T03:00'), 0)).toEqual({ later: '2026-12-08T09:00' })
    expect(decide(job({ own: true }), at('2026-12-07T10:01'), 3)).toEqual({ later: '2026-12-08T10:00' })
    expect(decide(job({ at: 'nonsense' }), at('2026-12-07T10:00'), 0)).toBe('drop')
  })
  it('does not say good morning in the evening', () => expect(decide(job({ repeat: 'daily' }), at('2026-12-07T19:00'), 0)).toEqual({ later: '2026-12-08T10:00' }))
  it('skips the weekend', () => expect(nextTime(job({ repeat: 'weekdays' }), at('2026-12-11T10:00'))).toBe('2026-12-14T10:00'))

  const chunk = (delta: unknown) => JSON.stringify({ choices: [{ delta }] })
  const prepare = (jobs: Job[]) => {
    saveSettings({ ready: true, proactive: true, unread: 0, own: '' })
    patch({ jobs, messages: { [MAIN]: [{ role: 'user', content: 'selam' }, { role: 'assistant', content: 'selam' }] }, running: {}, errors: {}, view: 'plan' })
  }
  it('writes first, with a notification, and only tools that need nobody', async () => {
    prepare([job({ at: '2020-01-01T10:00' })])
    const note = vi.spyOn(host, 'notify').mockResolvedValue()
    let body: { tools: { function: { name: string } }[] } | undefined
    vi.spyOn(host, 'aiStream').mockImplementation(async (_i, _p, b, on) => { body = b as typeof body; on(chunk({ content: 'Sınav nasıl geçti?' })) })
    await tick()
    expect(getState().messages[MAIN].at(-1)?.content).toBe('Sınav nasıl geçti?')
    expect(getState().settings.unread).toBe(1)
    expect(note).toHaveBeenCalledWith('Iris', 'Sınav nasıl geçti?')
    expect(getState().jobs).toEqual([])
    expect(body!.tools.map((t) => t.function.name)).not.toContain('send_mail')
  })
  it('stays quiet without a trace', async () => {
    prepare([job({ at: '2020-01-01T10:00' })])
    vi.spyOn(host, 'aiStream').mockImplementation(async (_i, _p, _b, on) => on(chunk({ content: 'SESSIZ' })))
    await tick()
    expect(getState().messages[MAIN]).toHaveLength(2)
    expect(getState().settings.unread).toBe(0)
  })
  it('tries again later without internet', async () => {
    prepare([job({ at: '2020-01-01T10:00' })])
    vi.spyOn(host, 'aiStream').mockRejectedValue('error sending request')
    await tick()
    expect(getState().messages[MAIN]).toHaveLength(2)
    expect(getState().jobs).toMatchObject([{ about: 'x', tries: 1 }])
    expect(getState().errors[MAIN]).toBe('')
  })
  it('refuses anything else even if the model asks for it', async () => expect((await runTool('r', 'send_mail', {}, MAIN, true)).text).toMatch(/away/))
})

it('offers each place its own tools', () => {
  const names = (p: Parameters<typeof toolSpecs>[0], w: string | null = null) => toolSpecs(p, w).map((t) => t.function.name)
  expect(names('main')).toContain('check_in')
  expect(names('chat', 'C:/x')).not.toContain('run_command')
  expect(names('workshop', 'C:/x')).toContain('run_command')
  expect(names('workshop', 'C:/x')).not.toContain('send_mail')
})

it('marks only what it saw, by number', async () => {
  saveSettings({ screen: 'always' })
  vi.spyOn(host, 'look').mockResolvedValue({ image: 'data:', things: [{ kind: 'button', name: 'Kaydet', at: [10, 20, 60, 40] }] })
  const draw = vi.spyOn(host, 'draw').mockResolvedValue()
  expect((await runTool('r', 'look_at_screen', {})).text).toContain('0 button "Kaydet" 35,30')
  await runTool('r', 'draw_on_screen', { marks: [{ target: 0, text: 'Buna bas' }, { target: 99, text: 'yok' }] })
  expect(draw).toHaveBeenCalledWith({ marks: [{ at: [10, 20, 60, 40], style: 'box', text: 'Buna bas' }] })
})

it('tells a wrong construction back to the model', async () => {
  vi.spyOn(host, 'aiStream').mockImplementationOnce(async (_i, _p, _b, on) => on(JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'a', function: { name: 'geometry', arguments: '{"title":"x","steps":["seg A B"]}' } }] } }] }))).mockImplementationOnce(async (_i, _p, _b, on) => on(JSON.stringify({ choices: [{ delta: { content: 'Tamam.' } }] })))
  const id = await send(null, 'çiz')
  expect(getState().messages[id].find((m) => m.role === 'tool')?.content).toContain('there is no point A')
})

describe('voice', () => {
  const f = (v: number) => new Float32Array(512).fill(v)
  const feed = (e: Ear, v: number, n: number, over = false) => Array.from({ length: n }, () => e.feed(f(v), over)).filter((x) => x !== null)
  it('hears a sentence and its end', () => {
    const e = new Ear()
    expect(feed(e, 0.003, 40)).toEqual([])
    expect(feed(e, 0.1, 30)).toEqual(['start'])
    const [said] = feed(e, 0.003, 40)
    expect(Array.isArray(said) && said.length > 30).toBe(true)
  })
  it('ignores a click, and a hum that was always there', () => {
    const e = new Ear()
    feed(e, 0.003, 40)
    expect(feed(e, 0.1, 2)).toEqual([])
    const fan = new Ear()
    feed(fan, 0.01, 400)
    expect(feed(fan, 0.02, 100)).toEqual([])
  })
  it('needs more to interrupt', () => {
    const e = new Ear()
    feed(e, 0.003, 40)
    expect(feed(e, 0.02, 30, true)).toEqual([])
    expect(feed(e, 0.2, 12, true)).toEqual(['start'])
  })
  it('packs sound and cuts text', () => {
    expect(atob(toWav([f(0)]))).toHaveLength(44 + 1024)
    expect(speakable('**Merhaba** [site](https://x.y)\n- bir\n```js\nkod\n``` son $x^2$')).toBe('Merhaba site bir son')
    expect(firstSentence('Bu oldukça uzun bir ilk cümle. Devam')).toBe('Bu oldukça uzun bir ilk cümle.')
    expect(firstSentence('Kısa. ')).toBe('')
  })
})

it('looks up what changes, and acts on a tool that was only written down', () => {
  for (const t of ['en güncel opus modeli nedir', 'iphone fiyatı ne', 'GTA 6 çıktı mı', 'bunu araştır']) expect(mustLookUp(t), t).toBe(true)
  for (const t of ['selam', 'bugün ne yapalım', 'fotosentez nedir', 'yeniden dene']) expect(mustLookUp(t), t).toBe(false)
  const say = (content: string): Msg => { const m: Msg = { role: 'assistant', content }; takeWritten(m, ['weather', 'send_mail'].map((name) => ({ function: { name } }))); return m }
  expect(say('<weather place="Innsbruck"/>\n\nNasıl?').tool_calls?.[0].function).toEqual({ name: 'weather', arguments: '{"place":"Innsbruck"}' })
  expect(say('<send_mail to="a@b.c" subject="x" text="y"/>').tool_calls).toBeUndefined()
})
