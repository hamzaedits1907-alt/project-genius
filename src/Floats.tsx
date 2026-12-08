import { emit, listen } from '@tauri-apps/api/event'
import { useEffect } from 'react'
import { send, stop } from './agent'
import { textOf } from './ai'
import { digest, type Do, type Reply } from './feed'
import { home, reply } from './Friends'
import { finishTask, focusTick, mark, startFocus, stopFocus } from './life'
import { host, inApp } from './host'
import { getState, MAIN, patch, saveSettings, useIris } from './store'
import { mayLookNow } from './tools'
import { plain } from './visuals/markup'

/** Two soft notes: it heard its name. */
function chime() {
  const ctx = new AudioContext()
  for (const [hz, at] of [[660, 0], [990, 0.11]]) {
    const [o, g] = [ctx.createOscillator(), ctx.createGain()]
    const t = ctx.currentTime + at
    o.frequency.value = hz
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(0.09, t + 0.02)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.32)
    o.connect(g).connect(ctx.destination)
    o.start(t)
    o.stop(t + 0.34)
  }
  setTimeout(() => void ctx.close(), 800)
}

/** Without a voice there is still the island to write in. */
async function talk() {
  const s = getState()
  if (s.settings.voiceAllowed && (await host.hasKey('gemini').catch(() => false))) patch({ talking: true, woken: true, voiceNow: null })
  else await host.islandOpen().catch(() => {})
}

async function called() {
  const s = getState()
  if (s.talking || !s.settings.ready) return
  chime()
  await talk()
}

/** Asked out there; the answer goes back there, and stands in the lasting conversation too. */
async function answer(text: string, shown: string, images: string[] = [], files?: { name: string; text: string }[]) {
  const tell = (text: string, done: boolean) => void emit('iris-reply', { asked: shown, text, done } satisfies Reply)
  if (!getState().settings.ready) return host.showMain()
  if (getState().running[MAIN]) return tell('Bir saniye, hâlâ bir önceki işteyim.', true)
  if (!getState().settings.island) await host.showMain().catch(() => {})
  tell('', false)
  await send(MAIN, text, images, { files, onText: (t) => tell(plain(t), false) })
  const s = getState()
  const last = s.messages[MAIN]?.findLast((m) => m.role === 'assistant' && textOf(m))
  // Something to play with stands in the window, not in a bubble.
  const acts = s.messages[MAIN]?.slice(s.messages[MAIN].findLastIndex((m) => m.role === 'user' && !m.hidden)).some((m) => m.tool_calls?.some((c) => /^(quiz|flashcards|review|plot|geometry|worked_steps|show_3d|simulate|draw|show_info|make_app|make_image)$/.test(c.function.name)))
  if (acts && !s.errors[MAIN]) { patch({ view: 'chat', current: MAIN }); await host.showMain().catch(() => {}) }
  tell(s.errors[MAIN] || (last ? plain(textOf(last)) : 'Tamam.'), true)
}

function obey(d: Do) {
  const s = getState()
  switch (d.do) {
    case 'ask': if (d.look) mayLookNow(); return void answer(d.text, d.shown ?? d.text)
    case 'given': return void answer(d.text, d.shown, d.given.images, d.given.text ? [{ name: d.given.name, text: d.given.text }] : undefined)
    case 'answer': { const a = s.asking ?? Object.values(s.asks)[0]; return a?.answer(d.yes) }
    case 'task': return finishTask(d.id)
    case 'habit': return mark(d.id)
    case 'focus': return d.minutes > 0 ? startFocus(d.minutes) : stopFocus()
    case 'reply': return void reply(d.id, d.text).catch((e) => console.error('reply', e))
    case 'home': return void home(d.id).catch((e) => console.error('home', e))
    case 'stop': return stop(MAIN)
    case 'voice': return void talk()
    case 'review': patch({ view: 'school', review: true }); return void host.showMain().catch(() => {})
    case 'hide': return void saveSettings(d.what === 'pet' ? { pet: false } : { island: false })
  }
}

/** Keeps what lives outside the window up to date. Shows nothing itself. */
export function Floats() {
  const island = useIris((s) => s.settings.island)
  const pet = useIris((s) => s.settings.pet)
  const ear = useIris((s) => s.settings.wake && !s.talking)
  const news = useIris((s) => JSON.stringify(digest(s)))
  useEffect(() => { void host.floats(island, pet).catch((e) => console.error('floats', e)) }, [island, pet])
  useEffect(() => { void host.wake(ear).catch((e) => console.error('wake', e)) }, [ear])
  useEffect(() => { if (inApp) void emit('iris-feed', JSON.parse(news)) }, [news])
  useEffect(() => {
    const t = setInterval(() => focusTick(), 1000)
    // Time goes on: what is next changes by itself.
    const m = inApp ? setInterval(() => void emit('iris-feed', digest(getState())), 30_000) : 0
    const offs = inApp ? [
      listen('iris-hello', () => void emit('iris-feed', digest(getState()))),
      listen<Do>('iris-do', ({ payload }) => obey(payload)),
      listen('wake', () => void called()),
      listen<string>('wake-state', ({ payload }) => patch({ wakeBad: payload })),
    ] : []
    return () => { clearInterval(t); clearInterval(m); for (const o of offs) void o.then((f) => f()) }
  }, [])
  return null
}
