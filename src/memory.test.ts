import { expect, it } from 'vitest'
import { learn, notesFor, pairs, rank, stems } from './memory'

it('finds what was said, whatever ending the words have', () => {
  const docs = pairs([
    { role: 'user', content: 'Yarın matematik sınavım var', at: 1 }, { role: 'assistant', content: 'Bol şans!' },
    { role: 'user', content: 'En sevdiğim yemek mantı', at: 2 }, { role: 'assistant', content: 'Güzel seçim.' },
    { role: 'tool', content: 'SECRET PAGE', tool_call_id: 'x' },
  ], 'main', 'x')
  expect(docs).toHaveLength(2)
  expect(rank('matematik sınavından ne aldım', docs, 1)[0].text).toContain('sınavım')
  expect(rank('ne sevdiğimi biliyor musun, mantı', docs, 1)[0].text).toContain('mantı')
  expect(rank('bu ne', docs, 3)).toEqual([])
  expect(stems('sınavım')).toEqual(stems('sınavdan'))
})

it('notes new things, adds to old ones, and never what was taken out or is secret', () => {
  const old = [{ id: 'abc123', text: 'Ankara\'da yaşıyor.', at: 1 }]
  const out = learn(old, '+ insanlar: Kardeşinin adı Emir.\n+ sen: Ankara\'da yaşıyor.\n~ [abc123]: İstanbul\'da yaşıyor, eskiden Ankara\'daydı.\n+ sen: Şifresi 1234.\n+ olanlar: Kedisi Pamuk öldü.\n- abc123\nYOK', ['Kedisi Pamuk öldü.'], 9)
  expect(out.map((m) => m.text)).toEqual(["İstanbul'da yaşıyor, eskiden Ankara'daydı.", 'Kardeşinin adı Emir.'])
  expect(out[1].kind).toBe('insanlar')
})

it('takes along what matters when there are too many notes', () => {
  const many = Array.from({ length: 200 }, (_, i) => ({ id: String(i), text: i === 3 ? 'Gitar çalıyor.' : `Not ${i}`, at: i, kind: 'olanlar' as const }))
  const got = notesFor(many, 'gitarım bozuldu', 50)
  expect(got).toHaveLength(50)
  expect(got.some((m) => m.id === '3')).toBe(true)
})
