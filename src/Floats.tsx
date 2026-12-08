import { emit, listen } from '@tauri-apps/api/event'
import { useEffect } from 'react'
import { digest, type Feed } from './feed'
import { host, inApp } from './host'
import { getState, patch, saveSettings, useIris } from './store'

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

async function called() {
  const s = getState()
  if (s.talking || !s.settings.ready) return
  chime()
  // Without a voice there is still the bar to write in.
  if (s.settings.voiceAllowed && (await host.hasKey('gemini').catch(() => false))) patch({ talking: true, woken: true, voiceNow: null })
  else await host.showQuick().catch(() => {})
}

/** Keeps what lives outside the window up to date. Shows nothing itself. */
export function Floats() {
  const island = useIris((s) => s.settings.island)
  const pet = useIris((s) => s.settings.pet)
  const ear = useIris((s) => s.settings.wake && !s.talking)
  const news = useIris((s) => JSON.stringify(digest(s)))
  useEffect(() => { void host.floats(island, pet).catch((e) => console.error('floats', e)) }, [island, pet])
  useEffect(() => { void host.wake(ear).catch((e) => console.error('wake', e)) }, [ear])
  useEffect(() => { if (inApp) void emit('iris-feed', JSON.parse(news) as Feed) }, [news])
  useEffect(() => {
    if (!inApp) return
    const offs = [
      listen('iris-hello', () => void emit('iris-feed', digest(getState()))),
      listen<string>('float-hide', ({ payload }) => saveSettings(payload === 'pet' ? { pet: false } : { island: false })),
      listen('wake', () => void called()),
      listen<string>('wake-state', ({ payload }) => patch({ wakeBad: payload })),
    ]
    return () => { for (const o of offs) void o.then((f) => f()) }
  }, [])
  return null
}
