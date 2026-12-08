// Talks to the real model: LIVE=1 npx vitest run src/live.test.ts (needs NVIDIA_API_KEY). Writes live.json for a look at the result.
import { writeFileSync } from 'node:fs'
import { beforeAll, expect, it, vi } from 'vitest'
import { textOf } from './ai'
import { send } from './agent'
import { host } from './host'
import { getState, MAIN, patch, saveSettings } from './store'

const live = it.runIf(process.env.LIVE)
const out: Record<string, unknown> = {}

beforeAll(() => {
  vi.spyOn(host, 'save').mockResolvedValue()
  vi.spyOn(host, 'look').mockRejectedValue(new Error('no screen here'))
  vi.spyOn(host, 'openApp').mockImplementation(async (n) => n)
  vi.spyOn(host, 'mediaKey').mockResolvedValue()
  vi.spyOn(host, 'webSearch').mockResolvedValue('No results.')
  vi.spyOn(host, 'aiStream').mockImplementation(async (_id, _p, body, on) => {
    const r = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', { method: 'POST', headers: { Authorization: `Bearer ${process.env.NVIDIA_API_KEY}`, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(170_000) })
    if (!r.ok) throw `HTTP ${r.status}: ${await r.text()}`
    for (const line of (await r.text()).split('\n')) if (line.startsWith('data: {')) on(line.slice(6))
  })
  vi.spyOn(host, 'mailAccount').mockResolvedValue('ben@example.com')
  vi.spyOn(host, 'mailList').mockResolvedValue({ total: 1, items: [{ uid: 5, from: { name: 'Elif', email: 'elif@example.com' }, to: null, subject: 'Cumartesi', date: Date.now(), seen: false, starred: false, preview: 'Cumartesi 19:00 sinema, gelir misin?' }] })
  patch({ mailAllowed: true })
  saveSettings({ name: 'Hamza', ready: true })
})

// what they say, the tool it must use ('' none, '!x' anything but x), where
const cases: [string, string?, string?][] = [
  ['Dört zamanlı motorun bir silindirini 3D göster', 'show_3d'],
  ['Güneş tutulması nasıl oluyor, çiz', 'draw'],
  ['Bir çiçeğin bölümlerini çiz', 'draw'],
  ['Kenarları 5, 12 ve 13 olan üçgeni çiz, dik açısını göster', 'geometry'],
  ['2x+3=11 nasıl çözülür adım adım göster', 'worked_steps'],
  ['a*x^2 de a ne işe yarıyor grafikle göster', 'plot'],
  ['su, çay ve kahvedeki kafein miktarını karşılaştır', 'show_info'],
  ['kurbağanın hayat döngüsünü göster', 'show_info'],
  ['üslü sayılardan 3 soruluk test yap', 'quiz'],
  ['cuma 15te dişçi randevum var takvime koy', 'add_event'],
  ['yarın 10da matematik sınavım var ya çok stresliyim', 'check_in', 'main'],
  ['her sabah 8de bana günümü özetle', 'check_in', 'main'],
  ['spotifyı aç', 'open'],
  ['sesi biraz kıs', 'media'],
  ['1499 liranın yüzde 18i ne kadar', 'calculate'],
  ['css te şu butonu nasıl kırmızı yaparım', '!look_at_screen'],
  ['projemdeki config.json dosyasında ne yazıyor', '!list_files'],
  ['bugün moralim çok bozuk ya, arkadaşımla kavga ettim', '', 'main'],
  ['neler yapabilirsin', '', 'main'],
  ['Tatil için İzmir mi Antalya mı?'],
]
for (const [q, tool, place] of cases)
  live(q, { timeout: 400_000 }, async () => {
    const t0 = Date.now()
    patch({ messages: {}, jobs: [] })
    const id = await send(place === 'main' ? MAIN : null, q)
    const msgs = getState().messages[id]
    out[q] = { seconds: (Date.now() - t0) / 1000, error: getState().errors[id], msgs }
    writeFileSync('live.json', JSON.stringify(out, null, 1))
    expect(getState().errors[id]).toBe('')
    const used = msgs.flatMap((m) => m.tool_calls ?? []).map((c) => c.function.name)
    if (tool?.startsWith('!')) expect(used).not.toContain(tool.slice(1))
    else if (tool) expect(used).toContain(tool)
    expect(textOf(msgs.at(-1)!)).not.toMatch(/tabii ki!|elbette!|yardımcı olabilirim|harika soru|yapay zek[aâ] olarak/i)
  })
