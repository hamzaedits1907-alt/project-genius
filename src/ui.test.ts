import { describe, expect, it } from 'vitest'
import { frame, readLab, Run } from './visuals/laws'
import { calc, controls, fill, number, plain, readUi, rowsOf } from './visuals/markup'

describe('answers that are built', () => {
  it('reads tags and forgives what is missing', () => {
    const n = readUi('Selam\n<grid><card title="A">x</card><card title="B">y', true) as any[]
    expect(n[1].kids.map((k: any) => k.attrs.title)).toEqual(['A', 'B'])
    expect(readUi('a `<card>` b')).toEqual(['a `<card>` b'])
    expect(readUi('yarım <sli', true)).toEqual(['yarım '])
    expect(rowsOf(['- A | 1\n2. B | 2'])).toEqual([['A', '1'], ['B', '2']])
    expect(plain('Merhaba\n<bars>\nA | 1\n</bars><ask>x</ask>')).toBe('Merhaba\n\nA: 1')
  })
  it('works sums out and never runs code', () => {
    const c = controls(readUi('<slider name="kişi" value="4" min="1" max="9"/><choice name="g">\nDünya | 9.81\nAy | 1.62\n</choice>'))
    expect(c.list.map((x) => x.start)).toEqual([4, 9.81])
    expect(fill('{kişi*250} TL, $\\frac{a}{b}$', { kişi: 8 })).toBe('2.000 TL, $\\frac{a}{b}$')
    expect(calc('2+3*-2^2')).toBe(-10)
    expect(calc('a>3 ? max(a,9) : 1', { a: 4 })).toBe(9)
    expect(calc('200*20%')).toBe(40)
    expect(() => calc('constructor')).toThrow()
    expect(() => calc('a.b', { a: 1 })).toThrow()
    expect([number('7.553'), number('12,5'), number('3.5'), number('₺1.250,50'), number('km*2', { km: 3 })]).toEqual([7553, 12.5, 3.5, 1250.5, 6])
  })
  it('runs an experiment by its laws, and what is grabbed follows the hand', () => {
    const law = readLab("a = 0.1\nw = 0\na' = w\nw' = -g/L*sin(a)\nline 0, 0, L*sin(a), -L*cos(a)\nball L*sin(a), -L*cos(a), 0.1\nthis is nonsense")
    const run = new Run(law, { g: 9.81, L: 1 })
    let turns = 0, last = 1
    for (let i = 0; i < 1000; i++) { run.step(0.01); const s = Math.sign(run.state.a); if (s !== last) turns++; last = s }
    // ten seconds at a period of two
    expect([9, 10]).toContain(turns)
    run.drag(1, 1, 0)
    expect(run.state.a).toBeCloseTo(Math.PI / 2, 1)
    expect(run.state.w).toBe(0)
    // out of reach: the nearest place, and it stays there
    run.drag(1, 0.3, -0.3)
    const a = run.state.a
    run.drag(1, 0.3, -0.3)
    expect(run.state.a).toBeCloseTo(a, 3)
    expect(a).toBeCloseTo(Math.PI / 4, 1)
    expect(frame(law, { g: 9.81, L: 3 })[1]).toBeLessThan(-3)
  })
  it('lets a ball bounce', () => {
    const b = new Run(readLab("y = 2\nv = 0\ny' = v\nv' = -9.81\nwhen y < 0.2: y = 0.2; v = -v*0.8\nball 0, y, 0.2"), {})
    let top = 0
    for (let i = 0; i < 300; i++) { b.step(0.01); expect(b.state.y).toBeGreaterThanOrEqual(0.2); if (i > 100) top = Math.max(top, b.state.y) }
    expect(top).toBeGreaterThan(0.6)
  })
})
