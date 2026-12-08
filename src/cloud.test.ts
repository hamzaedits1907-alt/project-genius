import { describe, expect, it } from 'vitest'
import { check, forbidden, readResults, toText } from '../supabase/functions/iris/web'
import { takeWritten, type Msg } from './ai'
import { addressOf } from './Links'
import { merge, mergeChat } from './merge'
import { browserKey } from './native'

const u = (content: string): Msg => ({ role: 'user', content })

describe('two devices become one', () => {
  it('keeps what both added and what one removed stays removed', () => {
    const base = [{ id: 'a', t: 1 }, { id: 'b', t: 1 }]
    expect(merge(base, [{ id: 'a', t: 1 }, { id: 'c', t: 1 }], [...base, { id: 'd', t: 1 }]).map((x: any) => x.id).sort()).toEqual(['a', 'c', 'd'])
  })
  it('does not lose an edit to a removal', () => expect(merge([{ id: 'a', t: 1 }], [], [{ id: 'a', t: 2 }])).toEqual([{ id: 'a', t: 2 }]))
  it('joins separate fields', () => expect(merge({ a: 1, b: 1 }, { a: 2, b: 1 }, { a: 1, b: 3 })).toEqual({ a: 2, b: 3 }))
  it('joins a conversation without saying anything twice', () => {
    const b = [u('1'), u('2')]
    expect(mergeChat(b, [...b, u('here')], [...b, u('there')]).map((m) => m.content)).toEqual(['1', '2', 'there', 'here'])
    expect(mergeChat(b, b, [...b, u('3')]).length).toBe(3)
    expect(mergeChat(b, [u('1')], b).length).toBe(1)
  })
})

describe('reading the web never reaches inside', () => {
  it.each(['http://localhost/', 'http://127.0.0.1/', 'http://2130706433/', 'http://0x7f.1/', 'http://169.254.169.254/x', 'http://[::1]/', 'http://[::ffff:127.0.0.1]/', 'http://[fd00::1]/', 'http://10.0.0.1', 'http://a.internal/', 'https://u:p@example.com/', 'https://example.com:8080/', 'file:///etc/passwd'])('refuses %s', (a) => expect(() => check(a)).toThrow())
  it('reads the ordinary', () => { expect(check('https://example.com/a').hostname).toBe('example.com'); expect(forbidden('8.8.8.8')).toBe(false); expect(forbidden('172.20.0.1')).toBe(true) })
  it('makes text of a page', () => expect(toText('<head><title>A &amp; B</title></head><script>x()</script><p>Bir</p><p>&#304;ki</p>')).toEqual({ title: 'A & B', text: 'Bir\nİki' }))
  it('finds results', () => expect(readResults('<h2 class="result__title"><a href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fa.com%2F&amp;rut=1">Bir <b>iki</b></a></h2><a class="result__snippet" href="x">metin</a>')[0]).toMatchObject({ url: 'https://a.com/', text: 'metin' }))
})

it('browser keys', () => {
  const k = (key: string, x = {}) => browserKey({ key, ctrlKey: false, shiftKey: false, altKey: false, ...x })
  expect(k('F5') && k('F12') && k('r', { ctrlKey: true }) && k('i', { ctrlKey: true, shiftKey: true })).toBe(true)
  expect(k('c', { ctrlKey: true }) || k('v', { ctrlKey: true }) || k('a') || k('r')).toBe(false)
})
it('addresses of sites', () => { expect(addressOf('okulum.com')).toBe('https://okulum.com'); expect(addressOf('merhaba')).toBeNull(); expect(addressOf('javascript:alert(1)')).toBeNull() })

it('a drawing written as text becomes one', () => {
  const tools = [{ function: { name: 'draw' } }]
  const m: Msg = { role: 'assistant', content: 'Bak: <draw title="Kedi" describe="Bir kedi" ready="circuit"></draw> sonra' }
  takeWritten(m, tools)
  expect(m.content).toBe('Bak:')
  expect(m.tool_calls![0].function).toEqual({ name: 'draw', arguments: '{"title":"Kedi","describe":"Bir kedi"}' })
  const code: Msg = { role: 'assistant', content: '```html <draw title="x"> ```' }
  takeWritten(code, tools)
  expect(code.tool_calls).toBeUndefined()
})
