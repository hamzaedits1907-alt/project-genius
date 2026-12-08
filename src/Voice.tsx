import { X } from 'lucide-react'
import { lazy, Suspense, useEffect, useState } from 'react'
import { send, stop } from './agent'
import { textOf } from './ai'
import { plain } from './visuals/markup'
import { Approval } from './Chat'
import { cut } from './cut'
import { host } from './host'
import { drive, type Mode } from './drive'
import { KeyField } from './Pages'
import { getState, MAIN, patch, saveSettings, useIris } from './store'
import { Ear, firstSentence, RATE, speakable, toWav } from './sound'

const Orb = lazy(() => import('./Orb'))
const SAYS: Record<Mode, string> = { start: 'Mikrofon açılıyor', listen: 'Dinliyorum', hear: 'Seni duyuyorum', think: 'Düşünüyorum', talk: 'Konuşuyorum' }

const end = () => patch({ talking: false, woken: false, voiceNow: null })
const close = () => cut(end, 'voice-end')

export function Voice() {
  const allowed = useIris((s) => s.settings.voiceAllowed)
  const [has, setHas] = useState<boolean>()
  useEffect(() => {
    const look = () => void host.hasKey('gemini').then(setHas, () => setHas(false))
    look()
    const t = setInterval(look, 2000)
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    addEventListener('keydown', key)
    return () => { clearInterval(t); removeEventListener('keydown', key) }
  }, [])
  return (
    <div className="voice" role="dialog" aria-modal aria-label="Sesli konuşma">
      <header><span>Sesli konuşma</span><button className="icon" aria-label="Kapat" autoFocus onClick={close}><X size={20} /></button></header>
      {allowed && has ? <Talk /> : (
        <div className="ask">
          {!allowed ? (
            <>
              <h1>18 yaşından büyük müsün?</h1>
              <p>Ses için Google'ın Gemini servisini kullanıyorum. Konuştukların yazıya çevrilmek için Google'a gider ve Google bu servisi 18 yaş altına izin vermiyor.</p>
              <div className="row"><button className="primary" onClick={() => saveSettings({ voiceAllowed: true })}>Evet, kabul ediyorum</button><button onClick={close}>Hayır, yazarak devam</button></div>
            </>
          ) : has === false && <><h1>Ses için bir anahtar lazım</h1><KeyField id="gemini" /></>}
        </div>
      )}
    </div>
  )
}

function Talk() {
  const [mode, setMode] = useState<Mode>('start')
  const [heard, setHeard] = useState('')
  const [said, setSaid] = useState('')
  const [bad, setBad] = useState('')
  const asking = useIris((s) => s.asking)
  useEffect(() => patch({ voiceNow: { mode, heard, said: said || bad } }), [mode, heard, said, bad])

  useEffect(() => {
    let over = false
    let now: Mode = 'start'
    drive.mode = 'start'
    let alone = 0
    const go = (m: Mode) => {
      if (over) return
      setMode((now = drive.mode = m))
      clearTimeout(alone)
      // Called by its name and nothing more to say: it goes away again.
      if (getState().woken && m === 'listen') alone = window.setTimeout(end, 9000)
    }
    const ctx = new AudioContext({ sampleRate: RATE })
    const out = new AudioContext()
    const meter = out.createAnalyser()
    meter.connect(out.destination)
    const micMeter = ctx.createAnalyser()
    for (const m of [meter, micMeter]) Object.assign(m, { fftSize: 1024, smoothingTimeConstant: 0.55 })
    const ear = new Ear()
    let mic: MediaStream | undefined
    /** Counts the turns: what belongs to an older one is thrown away. */
    let turn = 0
    let sound: AudioBufferSourceNode | undefined

    const hush = () => { turn++; try { sound?.stop() } catch { /* had ended */ } sound = undefined; speechSynthesis?.cancel() }

    const play = async (wav: string, mine: number) => {
      const buf = await out.decodeAudioData(Uint8Array.from(atob(wav), (c) => c.charCodeAt(0)).buffer)
      if (mine !== turn || over) return
      go('talk')
      await new Promise<void>((done) => { sound = out.createBufferSource(); sound.buffer = buf; sound.connect(meter); sound.onended = () => done(); sound.start() })
    }
    /** The voice of Windows, when Google's is used up. */
    const windows = (text: string, mine: number) => new Promise<void>((done) => {
      const voice = speechSynthesis.getVoices().find((v) => v.lang.startsWith('tr'))
      if (!voice || mine !== turn) return done()
      go('talk')
      const u = new SpeechSynthesisUtterance(text)
      Object.assign(u, { voice, lang: voice.lang, onend: () => done(), onerror: () => done() })
      speechSynthesis.speak(u)
    })
    const speak = async (ready: Promise<string | null>, text: string, mine: number) => {
      const wav = await ready
      if (mine !== turn || over) return
      return wav ? play(wav, mine) : windows(text, mine)
    }
    const fetchSound = (text: string) => host.say(text, getState().settings.voice).catch((e) => { if (!over) setBad(/429|quota/i.test(String(e)) ? 'Google’ın ücretsiz ses kotası doldu. Cevabı buradan okuyabilirsin.' : ''); return null })

    const answer = async (frames: Float32Array[]) => {
      const mine = ++turn
      go('think')
      setBad('')
      try {
        const words = await host.hear(toWav(frames))
        if (mine !== turn || over) return
        if (!/[\p{L}\p{N}]/u.test(words)) return go('listen')
        setHeard(words)
        setSaid('')
        let first = ''
        let playing = Promise.resolve() as Promise<unknown>
        const from = getState().messages[MAIN]?.length ?? 0
        await send(MAIN, words, [], {
          spoken: true,
          onText: (t) => {
            if (mine !== turn || over) return
            const text = speakable(plain(t))
            setSaid(text)
            // Two requests per answer: the first sentence at once, the rest together. More uses up the free quota.
            if (!first && (first = firstSentence(text))) playing = speak(fetchSound(first), first, mine)
          },
        })
        if (mine !== turn || over) return
        const error = getState().errors[MAIN]
        const all = speakable((getState().messages[MAIN] ?? []).slice(from).filter((m) => m.role === 'assistant').map(textOf).filter(Boolean).map(plain).at(-1) ?? '')
        setSaid(all)
        if (error) setBad(error)
        const rest = first && all.startsWith(first) ? all.slice(first.length).trim() : all
        const next = rest && rest !== first ? fetchSound(rest) : null
        await playing
        if (next) await speak(next, rest, mine)
      } catch (e) {
        const why = String(e)
        if (mine === turn && !over) setBad(/429|quota/i.test(why) ? 'Google’ın ücretsiz ses kotası doldu, biraz sonra yine dene.' : /40[013]|no-key/.test(why) ? 'Google anahtarı kabul etmedi. Ayarlardan kontrol et.' : 'Seni duyamadım, bir daha söyler misin?')
      }
      if (mine === turn) go('listen')
    }

    void (async () => {
      try {
        mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
        if (over) return mic.getTracks().forEach((t) => t.stop())
        await ctx.audioWorklet.addModule('/mic.js')
        await Promise.all([ctx.resume(), out.resume()])
        const node = new AudioWorkletNode(ctx, 'mic')
        const from = ctx.createMediaStreamSource(mic)
        from.connect(node)
        from.connect(micMeter)
        node.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
          if (over) return
          // Not while a question waits for a click, and not while it is already thinking.
          if (now === 'think' || now === 'start' || getState().asking) return ear.reset()
          const got = ear.feed(data, now === 'talk')
          if (got === 'start') { hush(); stop(MAIN); go('hear') }
          else if (Array.isArray(got)) got.length ? void answer(got) : go('listen')
        }
        go('listen')
      } catch (e) {
        if (!over) setBad(/NotAllowed|Permission/i.test(String(e)) ? 'Mikrofona izin yok. Windows Ayarları, Gizlilik, Mikrofon’dan izin ver.' : /NotFound/i.test(String(e)) ? 'Mikrofon bulamadım.' : `Mikrofon açılamadı: ${e}`)
      }
    })()

    const bars = new Uint8Array(meter.frequencyBinCount)
    /** Mean loudness between two pitches, 0 to 1. */
    const band = (rate: number, from: number, to: number) => {
      const at = (hz: number) => Math.round((hz / rate) * 1024)
      const part = bars.subarray(at(from), at(to))
      return part.reduce((s, v) => s + v, 0) / part.length / 255
    }
    let frame = requestAnimationFrame(function beat(ms) {
      const m = now === 'talk' ? meter : micMeter
      m.getByteFrequencyData(bars)
      const { sampleRate } = m.context
      // The quiet hiss of a room must not move it.
      const [low, high] = [band(sampleRate, 90, 700), band(sampleRate, 1200, 5000)].map((v) => Math.min(Math.max(v - 0.22, 0) * 1.7, 1))
      // The voice of Windows cannot be measured.
      const beats = now === 'talk' && !sound ? 0.35 + 0.25 * Math.sin(ms / 95) * Math.sin(ms / 340) : 0
      const on = now !== 'think' && now !== 'start'
      Object.assign(drive, on ? { level: Math.max(low, high * 0.8, beats), low: Math.max(low, beats), high: Math.max(high, beats * 0.6) } : { level: 0, low: 0, high: 0 })
      frame = requestAnimationFrame(beat)
    })
    return () => {
      over = true
      clearTimeout(alone)
      hush()
      cancelAnimationFrame(frame)
      mic?.getTracks().forEach((t) => t.stop())
      void ctx.close()
      void out.close()
    }
  }, [])

  return (
    <>
      <Suspense fallback={<div className="orb" />}><Orb /></Suspense>
      {asking && <Approval ask={asking} />}
      <p className="heard" role="status" key={mode}>{heard && mode !== 'listen' && mode !== 'hear' ? heard : bad ? '' : SAYS[mode]}</p>
      <p className={bad && !said ? 'said bad' : 'said'} aria-live="polite">{said || bad}</p>
    </>
  )
}
