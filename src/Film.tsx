import { X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ask, textOf, ULTRA } from './ai'
import { Aperture } from './Aperture'
import { Body } from './Body'
import { addDays } from './events'
import { daysTo, levelAt, span, streak, xp } from './life'
import { getState, MAIN, patch } from './store'

type Kind = 'day' | 'week'
type Scene = { over?: string; big: string; n?: number; sub?: string; bars?: number[]; kind?: 'open' | 'end'; ms: number }
const DAYS = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt']

function scenes(kind: Kind): Scene[] {
  const s = getState()
  const w = span(s.life, kind === 'week' ? 7 : 1)
  const since = Date.parse(`${w.from}T00:00`)
  const talks = (s.messages[MAIN] ?? []).filter((m) => m.role === 'user' && !m.wake && !m.hidden && (m.at ?? 0) >= since).length
  const weights = w.days.map((x) => x.d.focus + x.d.right * 2 + x.d.tasks * 5 + x.marks * 4)
  const best = s.life.goals.filter((g) => !g.target).map((g) => ({ g, n: streak(g.marks) })).sort((a, b) => b.n - a.n)[0]
  const exam = s.life.exams.find((e) => daysTo(e.date) >= 0)
  const { sum } = w
  const out: Scene[] = [{ kind: 'open', big: kind === 'week' ? 'Bu hafta' : 'Bugün', sub: new Date().toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' }), ms: 4200 }]
  if (sum.focus) out.push({ over: 'Odaklandın', big: 'dakika', n: sum.focus, sub: sum.focus >= 120 ? 'Bir uzun filmden fazla.' : 'Her dakikası senindi.', ms: 4600 })
  if (sum.tasks) out.push({ over: 'Bitirdin', big: 'iş', n: sum.tasks, sub: 'Üstü çizildi, arkada kaldı.', ms: 4400 })
  if (sum.right + sum.wrong) out.push({ over: 'Sorularda', big: 'doğru', n: sum.right, sub: sum.wrong ? `${sum.wrong} yanlış da var. Onları yine soracağım.` : 'Hiç yanlış yok.', ms: 4600 })
  if (kind === 'week' && Math.max(...weights) > 0) out.push({ over: 'En güçlü günün', big: new Date(`${w.days[w.best].day}T12:00`).toLocaleDateString('tr-TR', { weekday: 'long' }), bars: weights, ms: 5200 })
  if (best?.n > 1) out.push({ over: best.g.title, big: 'gün üst üste', n: best.n, sub: 'Zinciri kırma.', ms: 4400 })
  if (talks) out.push({ over: 'Bana', big: 'kere yazdın', n: talks, sub: 'Hepsini hatırlıyorum.', ms: 4200 })
  if (exam) out.push({ over: 'Sırada', big: exam.title, sub: daysTo(exam.date) ? `${daysTo(exam.date)} gün var.` : 'Bugün.', ms: 4400 })
  if (out.length === 1) out.push({ big: 'Sakin geçti', sub: 'Bazen bu da gerekir.', ms: 4200 })
  out.push({ kind: 'end', over: `${levelAt(xp(s.life))}. seviye`, big: s.settings.name ? `Devam, ${s.settings.name}.` : 'Devam.', ms: 7500 })
  return out
}

/** A line from Iris for the end. Not there in time, it is left out. */
async function lastWords(kind: Kind): Promise<string> {
  const { settings: s, life } = getState()
  const a = await ask({
    id: crypto.randomUUID(), provider: s.provider, model: s.provider === 'nvidia' ? ULTRA : s.model, quick: true, tools: [], onUpdate: () => {},
    system: `You write the last line of a short film about someone's ${kind}. One Turkish sentence, at most 16 words, natural and warm, speaking to them with "sen", about something concrete in the facts (focus is minutes, right and wrong are quiz answers, marks are habits kept). No big praise, no emoji, no quotation marks.`,
    messages: [{ role: 'user', content: JSON.stringify(span(life, kind === 'week' ? 7 : 1)) }],
  })
  return textOf(a).trim().replace(/^["“]|["”]$/g, '').slice(0, 160)
}

/** Slow chords and a low pulse, played live. Gives back how to end it. */
function score(ms: number) {
  const ctx = new AudioContext()
  const [now, end] = [ctx.currentTime, ctx.currentTime + ms / 1000]
  const out = ctx.createGain()
  out.gain.setValueAtTime(0, now)
  out.gain.linearRampToValueAtTime(0.2, now + 3)
  out.gain.setValueAtTime(0.2, Math.max(now + 3, end - 4))
  out.gain.linearRampToValueAtTime(0, end)
  const low = ctx.createBiquadFilter()
  low.frequency.setValueAtTime(350, now)
  low.frequency.linearRampToValueAtTime(1900, end - 3)
  low.connect(out).connect(ctx.destination)
  const chords = [[110, 164.8, 220, 261.6], [87.3, 174.6, 220, 261.6], [130.8, 196, 261.6, 329.6], [98, 146.8, 196, 246.9]]
  for (let t = now, i = 0; t < end; t += 5, i++)
    for (const hz of chords[i % 4]) for (const cents of [-6, 6]) {
      const [o, g] = [ctx.createOscillator(), ctx.createGain()]
      o.type = 'sawtooth'
      o.frequency.value = hz
      o.detune.value = cents
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(0.09, t + 1.5)
      g.gain.linearRampToValueAtTime(0, t + 6)
      o.connect(g).connect(low)
      o.start(t)
      o.stop(t + 6.1)
    }
  for (let t = now + 4; t < end - 4; t += 1.25) {
    const [o, g] = [ctx.createOscillator(), ctx.createGain()]
    o.frequency.setValueAtTime(95, t)
    o.frequency.exponentialRampToValueAtTime(38, t + 0.25)
    g.gain.setValueAtTime(0.7, t)
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.5)
    o.connect(g).connect(out)
    o.start(t)
    o.stop(t + 0.55)
  }
  return () => { out.gain.cancelScheduledValues(ctx.currentTime); out.gain.setTargetAtTime(0, ctx.currentTime, 0.15); setTimeout(() => void ctx.close(), 700) }
}

function Count({ to }: { to: number }) {
  const [n, set] = useState(0)
  useEffect(() => {
    const t0 = performance.now()
    let f = requestAnimationFrame(function go(t) {
      const k = Math.max(0, Math.min(1, (t - t0) / 1800))
      set(Math.round(to * (1 - (1 - k) ** 4)))
      if (k < 1) f = requestAnimationFrame(go)
    })
    return () => cancelAnimationFrame(f)
  }, [to])
  return <strong className="film-n">{n.toLocaleString('tr-TR')}</strong>
}

function Embers() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current!
    const g = c.getContext('2d')!
    const bits = Array.from({ length: 70 }, () => ({ x: Math.random(), y: Math.random(), v: 0.02 + Math.random() * 0.07, s: 0.6 + Math.random() * 2.4, h: 12 + Math.random() * 28 }))
    let last = performance.now()
    let f = requestAnimationFrame(function go(t) {
      const dt = Math.min(0.05, (t - last) / 1000)
      last = t
      if (c.width !== innerWidth || c.height !== innerHeight) { c.width = innerWidth; c.height = innerHeight }
      g.clearRect(0, 0, c.width, c.height)
      for (const b of bits) {
        b.y -= b.v * dt
        b.x += Math.sin(t / 900 + b.h) * 0.0004
        if (b.y < -0.02) { b.y = 1.02; b.x = Math.random() }
        g.globalAlpha = Math.max(0, 0.75 * Math.sin(Math.PI * Math.min(1, Math.max(0, b.y))))
        g.fillStyle = `hsl(${b.h} 100% 60%)`
        g.beginPath(); g.arc(b.x * c.width, b.y * c.height, b.s, 0, 7); g.fill()
      }
      f = requestAnimationFrame(go)
    })
    return () => cancelAnimationFrame(f)
  }, [])
  return <canvas ref={ref} />
}

const close = () => patch({ film: null })

export function Film({ kind }: { kind: Kind }) {
  const [list] = useState(() => scenes(kind))
  const [at, setAt] = useState(0)
  const [words, setWords] = useState('')
  useEffect(() => {
    void lastWords(kind).then(setWords, () => {})
    const end = score(list.reduce((n, s) => n + s.ms, 0))
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    addEventListener('keydown', key)
    return () => { end(); removeEventListener('keydown', key) }
  }, [kind, list])
  useEffect(() => { const t = setTimeout(() => (at + 1 < list.length ? setAt(at + 1) : close()), list[at].ms); return () => clearTimeout(t) }, [at, list])
  const s = list[at]
  const top = Math.max(...(s.bars ?? [1]), 1)
  const sub = s.kind === 'end' ? words : s.sub
  return (
    <div className="film" role="dialog" aria-label={kind === 'week' ? 'Haftanın filmi' : 'Günün filmi'}>
      <Embers />
      <div className="film-scene" key={at} style={{ animationDuration: `${s.ms}ms` }}>
        {s.kind === 'open' && <div className="film-eye"><Aperture size={Math.min(innerHeight, 760)} open={0.95} /></div>}
        {s.kind === 'end' && <div className="film-body"><Body size={190} wear={getState().life.wear} /></div>}
        {s.over && <span className="film-over">{s.over}</span>}
        {s.n != null && <Count to={s.n} />}
        <h1 className={s.n != null ? 'film-unit' : ''}>{s.big}</h1>
        {sub && <p>{sub}</p>}
        {s.bars && <div className="film-bars">{s.bars.map((b, i) => <div key={i}><i className={b === top ? 'top' : ''} style={{ height: `${4 + (b / top) * 150}px`, animationDelay: `${0.4 + i * 0.1}s` }} /><span>{DAYS[addDays(new Date(), i - s.bars!.length + 1).getDay()]}</span></div>)}</div>}
      </div>
      <button className="icon film-x" aria-label="Filmi kapat" onClick={close}><X size={20} /></button>
    </div>
  )
}
