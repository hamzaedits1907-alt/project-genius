import { beforeEach, describe, expect, it, vi } from 'vitest'
import { steer } from './agent'
import { forModel, type Msg } from './ai'
import { browse, leaveBrowser } from './browser'
import { host, type Page } from './host'
import { clashes, deliver, isNight, tick } from './jobs'
import { getState, MAIN, patch, saveSettings, type Watch } from './store'
import { runTool, toolSpecs, toPage } from './tools'
import { hits, lookAround, readSeen } from './watch'
import { mend, resume, startWork, stopWork, tellWork, workOf } from './work'

const chunk = (delta: unknown) => JSON.stringify({ choices: [{ delta }] })
const text = (t: string) => chunk({ content: t })
const tool = (name: string, args: unknown, id = 'c1') => chunk({ tool_calls: [{ index: 0, id, function: { name, arguments: JSON.stringify(args) } }] })
/** The model answers these, one after the other; the second look (no tools) always says OK. */
const looking = (b: unknown) => JSON.stringify((b as { messages: unknown[] }).messages[0]).includes('finding-out half')
const model = (...answers: string[]) => vi.spyOn(host, 'aiStream').mockImplementation(async (_i, _p, b, on) => looking(b) && !answers[0]?.includes('tool_calls') ? on(text('READY')) : on((b as { tools?: unknown }).tools ? (answers.shift() ?? text('Bitti.')) : text('OK')))
const until = async (f: () => unknown) => { await vi.waitFor(() => { if (!f()) throw new Error('not yet') }, 2000) }

beforeEach(() => {
  vi.restoreAllMocks()
  vi.spyOn(host, 'save').mockResolvedValue()
  vi.spyOn(host, 'notify').mockResolvedValue()
  vi.spyOn(host, 'browserShow').mockResolvedValue()
  vi.spyOn(host, 'cancel').mockResolvedValue()
  vi.spyOn(document, 'hasFocus').mockReturnValue(false)
  leaveBrowser(getState().browsing?.by ?? '')
  getState().works.forEach((w) => stopWork(w.id))
  patch({ works: [], watches: [], news: [], jobs: [], asks: {}, pending: {}, running: {}, errors: {}, browsing: null, messages: { [MAIN]: [] } })
  saveSettings({ ready: true, proactive: true, pulse: Number.MAX_SAFE_INTEGER, unread: 0, sites: {}, rules: { browser: 'ask', mail: 'ask', calendar: 'allow', documents: 'allow' } })
})

describe('background jobs', () => {
  it('works, reports in the endless conversation, and notifies', async () => {
    model(tool('plan', { steps: ['Ara', 'Yaz'], done: 0 }), text('En ucuzu 900 TL.'))
    const w = startWork('Fiyat', 'En ucuz klavyeyi bul')
    await until(() => workOf(w.id)?.state === 'done')
    expect(workOf(w.id)).toMatchObject({ plan: ['Ara', 'Yaz'], done: 2, result: 'En ucuzu 900 TL.' })
    deliver()
    expect(getState().messages[MAIN]).toMatchObject([{ role: 'assistant', content: 'En ucuzu 900 TL.', from: w.id }])
    expect(host.notify).toHaveBeenCalled()
  })
  it('runs three at once and the next when one is done', async () => {
    let go!: () => void
    const gate = new Promise<void>((r) => (go = r))
    vi.spyOn(host, 'aiStream').mockImplementation(async (_i, _p, b, on) => { if ((b as any).tools) await gate; on(text((b as any).tools ? 'Tamam.' : 'OK')) })
    const all = [1, 2, 3, 4].map((n) => startWork(`i${n}`, 'x'))
    expect(all.map((w) => workOf(w.id)!.state)).toEqual(['running', 'running', 'running', 'queued'])
    go()
    await until(() => all.every((w) => workOf(w.id)!.state === 'done'))
  })
  it('goes over it once more when the second look finds a fault', async () => {
    const seen: string[] = []
    let looks = 0
    vi.spyOn(host, 'aiStream').mockImplementation(async (_i, _p, b: any, on) => {
      if (looking(b)) return on(text('READY'))
      if (!b.tools) return on(text(looks++ ? 'OK' : 'The price is missing.'))
      seen.push(JSON.stringify(b.messages.at(-1).content))
      on(text(seen.length === 1 ? 'Klavye var.' : 'Klavye 900 TL.'))
    })
    const w = startWork('a', 'Fiyatı bul')
    await until(() => workOf(w.id)?.state === 'done')
    expect(seen[1]).toContain('The price is missing')
    expect(workOf(w.id)!.result).toBe('Klavye 900 TL.')
    expect(looks).toBe(1)
  })
  it('waits for a yes without disturbing the window, and says no when stopped', async () => {
    model(tool('send_mail', { to: 'a@b.c', subject: 's', text: 't' }), text('Gönderildi.'))
    vi.spyOn(host, 'mailAccount').mockResolvedValue('ben@x.y')
    const sent = vi.spyOn(host, 'mailSend').mockResolvedValue()
    patch({ view: 'plan' })
    const w = startWork('Mail', 'x')
    await until(() => getState().asks[w.id])
    expect(workOf(w.id)!.state).toBe('waiting')
    expect([getState().view, getState().asking]).toEqual(['plan', null])
    stopWork(w.id)
    await new Promise((r) => setTimeout(r, 30))
    expect(sent).not.toHaveBeenCalled()
    expect([workOf(w.id)!.state, getState().asks]).toEqual(['stopped', {}])
  })
  it('hears what is said meanwhile', async () => {
    let w!: ReturnType<typeof startWork>
    const last: unknown[] = []
    let n = 0
    vi.spyOn(host, 'aiStream').mockImplementation(async (_i, _p, b: any, on) => {
      if (looking(b)) return on(text('READY'))
      if (!b.tools) return on(text('OK'))
      last.push(b.messages.at(-1).content)
      if (!n++) steer(w.id, 'Kırmızı olsun')
      on(text('Buldum.'))
    })
    vi.spyOn(host, 'load').mockResolvedValue(null)
    w = startWork('a', 'Araba bul')
    await until(() => workOf(w.id)?.state === 'done')
    expect(last).toEqual(['Araba bul', 'Kırmızı olsun'])
  })
  it('can be taken up again when it is finished', async () => {
    model(text('Bir.'), text('İki.'))
    const w = startWork('a', 'x')
    await until(() => workOf(w.id)?.state === 'done')
    tellWork(w.id, 'Devam')
    await until(() => workOf(w.id)?.result === 'İki.')
  })
  it('goes on after a restart, but not for ever', async () => {
    model(text('Bitti.'))
    const base = { title: 'a', goal: 'x', at: 1, state: 'waiting' as const }
    patch({ works: [{ ...base, id: 'work-1' }, { ...base, id: 'work-2', resumed: 3 }], messages: { 'work-1': [{ role: 'user', content: 'x' }, { role: 'assistant', content: null, tool_calls: [{ id: 'q', type: 'function', function: { name: 'browser', arguments: '{}' } }] }] } })
    resume()
    expect(workOf('work-2')!.state).toBe('failed')
    await until(() => workOf('work-1')!.state === 'done')
    expect(getState().messages['work-1'][2]).toMatchObject({ role: 'tool', tool_call_id: 'q' })
  })
  it('does not let a promise stand that nobody keeps', async () => {
    const { send } = await import('./agent')
    model(text('Zaten araştırıyorum, bitince yazarım.'), tool('start_work', { title: 'a', goal: 'x' }), text('Başladım.'))
    await send(MAIN, 'Kulaklık araştır')
    expect(getState().works).toHaveLength(1)
    expect(JSON.stringify(getState().messages[MAIN])).not.toContain('Zaten')
  })
  it('does nothing while paused', () => {
    saveSettings({ proactive: false })
    expect(workOf(startWork('a', 'x').id)!.state).toBe('queued')
  })
  it('mends a cut-off conversation', () => {
    const call = (id: string) => ({ id, type: 'function' as const, function: { name: 'x', arguments: '{}' } })
    const m = mend([{ role: 'user', content: 'a' }, { role: 'assistant', content: null, tool_calls: [call('1'), call('2')] }, { role: 'tool', tool_call_id: '2', content: 'iki' }, { role: 'user', content: 'b' }])
    expect(m.map((x) => x.tool_call_id ?? x.role)).toEqual(['user', 'assistant', '1', '2', 'user'])
  })
  it('keeps a long job within what a model can read', () => {
    const msgs: Msg[] = [{ role: 'user', content: 'x' }, ...Array.from({ length: 40 }, (_, i): Msg[] => [{ role: 'assistant', content: null, tool_calls: [{ id: `${i}`, type: 'function', function: { name: 'x', arguments: '{}' } }] }, { role: 'tool', tool_call_id: `${i}`, content: 'y'.repeat(9000) }]).flat()]
    const out = forModel([...msgs, { role: 'user', content: 'go on' }], 'nvidia', undefined, true).slice(0, -1) as Msg[]
    expect(out).toHaveLength(81)
    expect(out[0].content).toBe('x')
    expect(JSON.stringify(out).length).toBeLessThan(130_000)
    expect(String(out.at(-1)!.content).length).toBe(9000)
  })
  it('has its own tools, and only there', async () => {
    const names = (p: Parameters<typeof toolSpecs>[0]) => toolSpecs(p, null).map((t) => t.function.name)
    expect(names('work')).toContain('browser')
    expect(names('work')).not.toContain('start_work')
    expect(names('work')).not.toContain('look_at_screen')
    expect(names('main')).not.toContain('browser')
    expect(names('alone')).not.toContain('start_work')
    expect((await runTool('r', 'browser', { action: 'open', url: 'https://x.y' }, MAIN)).text).toContain('no tool')
  })
})

describe('the browser', () => {
  const page = (p: Partial<Page> = {}): Page => ({ url: 'https://www.shop.example/a', title: 'Shop', text: 'hello', more: 0, secret: false, things: [{ kind: 'field', name: 'Ad' }, { kind: 'button', name: 'Filtrele' }, { kind: 'button', name: 'Siparişi onayla' }, { kind: 'field', name: 'Şifre', secret: true }, { kind: 'link', name: 'Ürün', to: 'https://shop.example/b' }, { kind: 'field', name: 'Ara', search: true }, { kind: 'button', name: 'Devam', submits: true }], ...p })
  const yes = async () => true
  const go = (a: Record<string, unknown>, by = 'work-b', may = yes) => browse(a, by, may)
  const doIt = () => vi.mocked(host.browserDo)
  /** Answers the next questions and notes their titles. */
  const answers = (...a: boolean[]) => {
    const asked: string[] = []
    const t = setInterval(() => { const q = getState().asks['work-b']; if (q) { asked.push(q.title); q.answer(a.shift() ?? false) } }, 2)
    return { asked, end: () => clearInterval(t) }
  }
  beforeEach(async () => {
    vi.spyOn(host, 'browserOpen').mockImplementation(async (url) => page({ url }))
    vi.spyOn(host, 'browserRead').mockImplementation(async () => page())
    vi.spyOn(host, 'browserDo').mockImplementation(async () => page())
    vi.spyOn(host, 'browserSearch').mockImplementation(async () => page())
    vi.spyOn(host, 'browserShot').mockResolvedValue('data:x')
    await go({ action: 'open', url: 'https://www.shop.example/a' })
  })
  it('reads, follows links and searches without asking', async () => {
    const q = answers()
    await go({ action: 'click', nr: 4 })
    await go({ action: 'type', nr: 5, text: 'klavye' })
    expect(host.browserSearch).toHaveBeenCalled()
    q.end()
    expect(q.asked).toEqual([])
  })
  it('asks once per site, and again before anything that commits', async () => {
    const q = answers(true, true, false)
    await go({ action: 'type', nr: 0, text: 'Hamza' })
    await go({ action: 'click', nr: 1 }) // something was typed, so even a plain button is asked
    expect((await go({ action: 'click', nr: 2 })).text).toContain('said no')
    q.end()
    expect(q.asked).toEqual(['shop.example sitesinde tıklayıp yazayım mı?', '“Filtrele” tuşuna basayım mı?', '“Siparişi onayla” tuşuna basayım mı?'])
    expect(doIt()).toHaveBeenCalledTimes(2)
  })
  it('still asks before committing where it may always click', async () => {
    saveSettings({ sites: { 'shop.example': 'allow' }, rules: { ...getState().settings.rules, browser: 'allow' } })
    const q = answers(false, false)
    await go({ action: 'click', nr: 1 })
    await go({ action: 'click', nr: 2 })
    await go({ action: 'click', nr: 6 })
    q.end()
    expect(q.asked).toHaveLength(2)
    expect(doIt()).toHaveBeenCalledTimes(1)
  })
  it('sends a message only after a yes, and says what Discord thinks of it', async () => {
    const send = vi.spyOn(host, 'browserSend').mockImplementation(async () => page())
    const dm = page({ url: 'https://discord.com/channels/@me/1', things: [{ kind: 'textbox', name: 'Message @Ali' }] })
    vi.mocked(host.browserRead).mockResolvedValue(dm)
    vi.mocked(host.browserDo).mockResolvedValue(dm)
    saveSettings({ sites: { 'discord.com': 'allow' }, rules: { ...getState().settings.rules, browser: 'allow' } })
    await go({ action: 'read' })
    let asked = ''
    const t = setInterval(() => { const q = getState().asks['work-b']; if (q) { asked = `${q.detail} ${q.code}`; q.answer(false) } }, 2)
    expect((await go({ action: 'send', nr: 0, text: 'Selam' })).text).toContain('said no')
    clearInterval(t)
    expect(send).not.toHaveBeenCalled()
    expect(asked).toMatch(/Message @Ali.*Discord.*Selam/)
    const q = answers(true)
    await go({ action: 'send', nr: 0, text: 'Selam' })
    q.end()
    expect(send).toHaveBeenCalledWith(0, 'Message @Ali', 'Selam')
  })
  it('never touches a password', async () => {
    expect((await go({ action: 'type', nr: 3, text: 'x' })).text).toContain('Only the person')
    expect(doIt()).not.toHaveBeenCalled()
  })
  it('keeps off blocked sites, also through a link', async () => {
    saveSettings({ sites: { 'evil.example': 'block' } })
    expect((await go({ action: 'open', url: 'evil.example/x' })).text).toContain('blocked')
    vi.mocked(host.browserRead).mockResolvedValue(page({ things: [{ kind: 'link', name: 'a', to: 'https://www.evil.example' }] }))
    await go({ action: 'read' })
    expect((await go({ action: 'click', nr: 0 })).text).toContain('blocked')
  })
  it('belongs to one job at a time', async () => {
    expect((await go({ action: 'open', url: 'https://a.b' }, 'work-other')).text).toContain('Another job')
    leaveBrowser('work-b')
    expect((await go({ action: 'open', url: 'https://a.b' }, 'work-other')).text).toContain('hello')
    leaveBrowser('work-other')
  })
  it('does not carry mail out in an address', async () => {
    patch({ running: { 'work-b': 'r' }, messages: { [MAIN]: [{ role: 'assistant', content: null, tool_calls: [{ id: 'm', type: 'function', function: { name: 'read_mail', arguments: '{}' } }] }] } })
    const q = answers(false)
    expect((await runTool('r', 'browser', { action: 'open', url: 'https://x.y/?secret' }, 'work-b')).text).toContain('said no')
    q.end()
    expect(q.asked).toEqual(['İnternete bunu göndereyim mi?'])
  })
})

describe('programs on the computer', () => {
  const at = (things: any[]) => ({ exe: 'notepad', title: 'Not', text: '', things })
  it('asks before it even reads, before replacing text and before saving', async () => {
    const { program, leavePrograms } = await import('./programs')
    leavePrograms('work-p')
    vi.spyOn(host, 'programList').mockResolvedValue([{ id: '7', exe: 'notepad', title: 'Not' }])
    const read = vi.spyOn(host, 'programRead').mockResolvedValue(at([{ kind: 'field', name: 'Metin', value: 'eski' }, { kind: 'button', name: 'Kaydet' }, { kind: 'field', name: 'PIN', secret: true }]))
    const act = vi.spyOn(host, 'programDo').mockResolvedValue(at([]))
    const asked: string[] = []
    const yes = [false, true, false, false]
    const t = setInterval(() => { const q = getState().asks['work-p']; if (q) { asked.push(q.title); q.answer(yes.shift()!) } }, 2)
    const go = (a: any) => program(a, 'work-p', async () => '')
    expect((await go({ action: 'read', window: '7' })).text).toContain('said no')
    expect(read).not.toHaveBeenCalled()
    await go({ action: 'read', window: '7' })
    await go({ action: 'type', nr: 0, text: 'yeni' })
    await go({ action: 'click', nr: 1 })
    expect((await go({ action: 'type', nr: 2, text: '1' })).text).toContain('Only the person')
    clearInterval(t)
    expect(asked).toHaveLength(4)
    expect(act).not.toHaveBeenCalled()
    expect((await go({ action: 'read', window: '9' })).text).toContain('off limits')
  })
})

describe('the phone', () => {
  it('may answer only the question it was asked, and a no wins', async () => {
    vi.useFakeTimers()
    const { approve } = await import('./store')
    saveSettings({ phone: 'iris-aaaaaaaaaaaaaaaaaaaaaaaa', phoneYes: true })
    let code = ''
    vi.spyOn(host, 'phoneSend').mockImplementation(async (_t, _a, _b, buttons) => { code = buttons[0]?.[1] ?? 'none' })
    const got = vi.spyOn(host, 'phoneAnswers').mockResolvedValue(['yes something-else'])
    patch({ works: [{ id: 'work-t', title: 'a', goal: 'x', state: 'running', at: 1 }] })
    let answer: boolean | null = null
    void approve({ title: 'Göndereyim mi?', code: 'Selam', yes: 'Gönder' }, 'work-t').then((a) => (answer = a))
    await vi.advanceTimersByTimeAsync(11_000)
    expect(answer).toBe(null)
    got.mockResolvedValue([code, code.replace('yes', 'no')])
    await vi.advanceTimersByTimeAsync(11_000)
    expect(answer).toBe(false)
    void approve({ title: 'x', code: 'y'.repeat(2000), yes: 'Gönder' }, 'work-t')
    await vi.advanceTimersByTimeAsync(10)
    expect(code).toBe('none')
    vi.useRealTimers()
    saveSettings({ phone: '', phoneYes: false })
  })
})

describe('keeping an eye on things', () => {
  const watch = (p: Partial<Watch> = {}): Watch => ({ id: 'w', what: 'Klavye', url: 'https://x.y', every: 60, next: 0, seen: [], at: 0, ...p })
  const at = (number: number | null, value = `${number}`) => ({ at: 0, value, number })
  const now = (number: number | null, hit = false, value = `${number}`) => ({ value, number, hit, say: 's' })
  it('trusts the number, not the model', () => {
    expect(hits(watch({ below: 1000, seen: [at(1200)] }), now(999))).toBe(true)
    expect(hits(watch({ below: 1000, seen: [at(1200)] }), now(1100, true))).toBe(false)
    expect(hits(watch({ below: 1000, seen: [at(990)] }), now(980, true))).toBe(false) // said already
    expect(hits(watch({ below: 1000 }), now(900))).toBe(true)
    expect(hits(watch({ above: 5, seen: [at(4)] }), now(null, true))).toBe(false)
  })
  it('without a number: only news, never on the first look', () => {
    expect(hits(watch(), now(null, true, 'A'))).toBe(false)
    expect(hits(watch({ seen: [at(null, 'A')] }), now(null, true, 'B'))).toBe(true)
    expect(hits(watch({ seen: [at(null, 'A')] }), now(null, true, 'A'))).toBe(false)
  })
  it('reads sloppy JSON and refuses none', () => {
    expect(readSeen('```json\n{"value":"1 TL","number":1,"hit":false}\n```')).toMatchObject({ value: '1 TL', number: 1 })
    expect(() => readSeen('{"value":null}')).toThrow()
    expect(() => readSeen('yok')).toThrow()
  })
  it('speaks up once, and does not ask the model about a page that has not changed', async () => {
    const read = vi.spyOn(host, 'webRead').mockResolvedValue('a'.repeat(600))
    const ai = vi.spyOn(host, 'aiStream').mockImplementation(async (_i, _p, _b, on) => on(text('{"value":"900 TL","number":900,"hit":true,"say":"900 oldu."}')))
    patch({ watches: [watch({ below: 1000, seen: [at(1200)] })] })
    await lookAround(1000)
    await lookAround(2000) // not due
    await lookAround(9_000_000)
    expect([read.mock.calls.length, ai.mock.calls.length]).toEqual([2, 1])
    expect(getState().news).toMatchObject([{ watch: 'w' }])
  })
  it('gives up after four failures and says so once', async () => {
    vi.spyOn(host, 'webRead').mockRejectedValue('x')
    vi.spyOn(host, 'browserOpen').mockRejectedValue('x')
    patch({ watches: [watch()] })
    for (let i = 1; i < 8; i++) await lookAround(i * 10_000_000)
    expect(getState().watches[0]).toMatchObject({ paused: true, fails: 4 })
    expect(getState().news).toHaveLength(1)
  })
})

describe('speaking up', () => {
  it('waits for the end of a game', async () => {
    saveSettings({ quietFrom: '00:00', quietTo: '00:00' })
    const game = vi.spyOn(host, 'userBusy').mockResolvedValue(true)
    patch({ news: [{ text: 'Bitti.' }] })
    await tick()
    expect(getState().news).toHaveLength(1)
    game.mockResolvedValue(false)
    await tick()
    expect(getState().news).toHaveLength(0)
    saveSettings({ quietFrom: '22:30', quietTo: '08:00' })
  })
  it('knows the night, over midnight or not', () => {
    const t = (s: string) => isNight(new Date(`2026-12-07T${s}`))
    expect([t('23:00'), t('07:59'), t('08:00'), t('22:29')]).toEqual([true, true, false, false])
    saveSettings({ quietFrom: '13:00', quietTo: '15:00' })
    expect([t('14:00'), t('15:00'), t('23:00')]).toEqual([true, false, false])
    saveSettings({ quietFrom: '22:30', quietTo: '08:00' })
  })
  it('sees a clash, but not where one thing ends as the next begins', () => {
    const e = (title: string, start: string, end: string) => ({ id: title, seriesId: title, title, start: `2026-12-08T${start}`, end: `2026-12-08T${end}` })
    expect(clashes([e('A', '10:00', '11:00'), e('B', '10:30', '12:00'), e('C', '12:00', '13:00')])).toEqual(['"A" (2026-12-08T10:00) and "B" (2026-12-08T10:30) overlap'])
  })
})

it('takes an app out of what a model says, and refuses broken ones', async () => {
  const { readApp } = await import('./visuals/builder')
  const app = '<div class="card"><button id="b">Bas</button></div><script>b.onclick = () => {}</script>'
  expect(readApp(`Burada:\n\`\`\`html\n${app}\n\`\`\``)).toBe(app)
  expect(readApp(`<html><body class="x">${app}</body></html>`)).toBe(app)
  expect(() => readApp(app.replace('</script>', ''))).toThrow('cut off')
  expect(() => readApp(`${app}<script src="https://cdn.x/y.js"></script>`)).toThrow('outside')
  expect(() => readApp('Olmaz.')).toThrow()
})

it('saves pages that cannot run anything', () => {
  const h = toPage('A<script>', '# Merhaba\n<script>x()</script><img src=x onerror=x()>\n\n[a](javascript:x())')
  expect(h).not.toMatch(/<script|onerror|javascript:/)
  expect(h).toContain('Merhaba')
})
