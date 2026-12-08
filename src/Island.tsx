import { emitTo, listen } from '@tauri-apps/api/event'
import { ArrowUp, ArrowUpRight, Bell, Hand, Pause, Play, SkipBack, SkipForward } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Aperture } from './Aperture'
import { feed, type Feed } from './feed'
import { host, inApp } from './host'
import './float.css'

type Music = { title: string; artist: string; playing: boolean; at: number; end: number }
type Note = { title: string; body: string }
const EMPTY: Feed = { name: 'Iris', busy: false, work: null, ask: '', voice: null }
const SAYS: Record<string, string> = { start: 'Bir saniye', listen: 'Dinliyorum', hear: 'Seni duyuyorum', think: 'Düşünüyorum', talk: '' }

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

function Wave({ on }: { on: boolean }) {
  return <span className={on ? 'wave on' : 'wave'} aria-hidden>{[0, 1, 2, 3, 4].map((i) => <i key={i} style={{ animationDelay: `${[-0.2, -0.7, -0.4, -0.9, -0.1][i]}s` }} />)}</span>
}

function Player({ music, cover }: { music: Music; cover: string | null }) {
  const from = useRef({ at: music.at, t: Date.now() })
  const [, beat] = useState(0)
  useEffect(() => { from.current = { at: music.at, t: Date.now() } }, [music])
  useEffect(() => { const t = setInterval(() => beat((n) => n + 1), 500); return () => clearInterval(t) }, [])
  const at = Math.min(from.current.at + (music.playing ? (Date.now() - from.current.t) / 1000 : 0), music.end || Infinity)
  const key = (a: string) => void host.mediaKey(a, 1).catch(() => {})
  return (
    <div className="player">
      <div className="track">
        <Cover src={cover} />
        <div><b>{music.title}</b><span>{music.artist}</span></div>
        <Wave on={music.playing} />
      </div>
      {music.end > 1 && <div className="bar"><span>{clock(at)}</span><div><i style={{ scale: `${at / music.end} 1` }} /></div><span>-{clock(Math.max(0, music.end - at))}</span></div>}
      <div className="keys-row">
        <button aria-label="Önceki" onClick={() => key('previous')}><SkipBack size={20} fill="currentColor" /></button>
        <button aria-label={music.playing ? 'Durdur' : 'Çal'} onClick={() => key('play_pause')}>{music.playing ? <Pause size={26} fill="currentColor" /> : <Play size={26} fill="currentColor" />}</button>
        <button aria-label="Sonraki" onClick={() => key('next')}><SkipForward size={20} fill="currentColor" /></button>
      </div>
    </div>
  )
}

const Cover = ({ src }: { src: string | null }) => (src ? <img className="cover" src={src} alt="" /> : <span className="cover none-yet"><Aperture size={18} /></span>)

export function Island() {
  const [f, setF] = useState(EMPTY)
  const [music, setMusic] = useState<Music | null>(null)
  const [cover, setCover] = useState<string | null>(null)
  const [note, setNote] = useState<Note | null>(null)
  const [open, setOpen] = useState(false)
  const [near, setNear] = useState(false)
  const [text, setText] = useState('')
  const [answer, setAnswer] = useState<{ asked: string; text: string; done: boolean } | null>(null)
  const [now, setNow] = useState(() => new Date())
  /** Music that stands still for a while makes room. */
  const [stale, setStale] = useState(false)
  const pill = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const [tall, setTall] = useState(0)
  const mine = useRef(false)

  useEffect(() => {
    const beat = setInterval(() => void host.floatAlive().catch(() => {}), 2000)
    const t = setInterval(() => setNow(new Date()), 10_000)
    const off = inApp ? [
      feed(setF),
      listen<Music | null>('music', ({ payload }) => setMusic(payload)),
      listen<Note>('note', ({ payload }) => setNote(payload)),
      listen<{ text: string; done: boolean }>('quick-answer', ({ payload }) => { if (mine.current) setAnswer((a) => ({ asked: a?.asked ?? '', ...payload })); if (payload.done) mine.current = false }),
    ] : []
    const blur = () => { if (!mine.current) setOpen(false) }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    const no = (e: Event) => e.preventDefault()
    addEventListener('blur', blur)
    addEventListener('keydown', key)
    addEventListener('contextmenu', no)
    if (import.meta.env.DEV) Object.assign(window, { isl: { setF, setMusic, setCover, setNote, setOpen, setAnswer, EMPTY } })
    return () => { clearInterval(beat); clearInterval(t); for (const o of off) void o.then((x) => x()); removeEventListener('blur', blur); removeEventListener('keydown', key); removeEventListener('contextmenu', no) }
  }, [])

  const song = music && music.title + music.artist
  useEffect(() => {
    setCover(null)
    if (!song || !inApp) return
    let over = false
    // The picture often comes a moment after the name.
    const look = () => void host.musicCover().then((c) => { if (!over) setCover(c) }, () => {})
    look()
    const again = setTimeout(look, 1800)
    return () => { over = true; clearTimeout(again) }
  }, [song])
  useEffect(() => {
    setStale(false)
    if (!music || music.playing) return
    const t = setTimeout(() => setStale(true), 20_000)
    return () => clearTimeout(t)
  }, [music?.playing, song])

  // A message stays until it was seen: the mouse came by, or a good while went by.
  useEffect(() => {
    if (!note) return
    const t = setTimeout(() => setNote(null), near ? 2500 : 45_000)
    return () => clearTimeout(t)
  }, [note, near])

  // Left alone after the answer, it folds up again.
  useEffect(() => {
    if (!open || near || (answer && !answer.done)) return
    const t = setInterval(() => { if (!document.hasFocus()) setOpen(false) }, 6000)
    return () => clearInterval(t)
  }, [open, near, answer])

  const tune = music && !(stale && !music.playing) ? music : null
  const kind = open ? 'open' : f.voice ? 'voice' : f.ask ? 'ask' : note ? 'note' : f.busy ? 'busy' : f.work ? 'work' : tune ? 'music' : near ? 'hello' : 'rest'

  useLayoutEffect(() => {
    const el = inner.current
    if (!el) return
    const measure = () => setTall(el.offsetHeight)
    measure()
    const o = new ResizeObserver(measure)
    o.observe(el)
    return () => o.disconnect()
  }, [kind])

  // Clicks around it fall through to what is behind.
  useEffect(() => {
    const el = pill.current!
    let last = ''
    const tell = () => {
      const r = el.getBoundingClientRect()
      const k = devicePixelRatio || 1
      const m = 4
      const parts = [[r.left - m, 0, r.right + m, r.bottom + m].map((v) => Math.round(v * k))]
      const s = JSON.stringify(parts)
      if (s !== last) { last = s; void host.floatSolid(parts).catch(() => {}) }
    }
    tell()
    const o = new ResizeObserver(tell)
    o.observe(el)
    return () => o.disconnect()
  }, [])

  const ask = () => {
    const q = text.trim()
    if (!q || (answer && !answer.done)) return
    mine.current = true
    setAnswer({ asked: q, text: '', done: false })
    setText('')
    void emitTo('main', 'quick-ask', q)
  }
  const main = () => { setNote(null); setOpen(false); void host.showMain().catch(() => {}) }
  const press = () => {
    if (open) return
    if (kind === 'note' || kind === 'ask') return main()
    setOpen(true)
  }

  const width = { open: 400, voice: 330, ask: 320, note: 350, busy: 190, work: 270, music: 230, hello: 168, rest: 72 }[kind]
  const height = kind === 'rest' ? 9 : Math.max(tall, 36)
  return (
    <div className="island-stage">
      <div ref={pill} className={`island is-${kind}`} style={{ width, height }} onPointerEnter={() => setNear(true)} onPointerLeave={() => setNear(false)} onClick={press} role={open ? undefined : 'button'} aria-label="Iris">
        <div ref={inner} className="island-in" key={kind} style={{ width }}>
          {kind === 'hello' && <div className="line"><Aperture size={18} /><span>{f.name}</span><em>{now.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}</em></div>}
          {kind === 'busy' && <div className="line"><Aperture size={20} busy /><span>Düşünüyorum</span><Wave on /></div>}
          {kind === 'work' && f.work && <div className="line"><Aperture size={20} busy /><span>{f.work.title}</span>{f.work.of > 0 && <em>{f.work.done}/{f.work.of}</em>}</div>}
          {kind === 'music' && tune && <div className="line"><Cover src={cover} /><span className="song">{tune.title}</span><Wave on={tune.playing} /></div>}
          {kind === 'ask' && <div className="line tall"><Hand size={20} /><span><b>Sana bir sorum var</b>{f.ask}</span></div>}
          {kind === 'note' && note && <div className="line tall"><Bell size={20} /><span><b>{note.title}</b>{note.body}</span></div>}
          {kind === 'voice' && f.voice && <div className="line tall voice-line"><Aperture size={26} busy={f.voice.mode === 'think'} open={f.voice.mode === 'hear' ? 0.9 : 0.5} /><span><b>{f.voice.mode === 'talk' ? f.name : SAYS[f.voice.mode] ?? ''}</b>{f.voice.mode === 'talk' ? f.voice.said : f.voice.mode === 'think' ? f.voice.heard : ''}</span><Wave on={f.voice.mode === 'hear' || f.voice.mode === 'talk'} /></div>}
          {kind === 'open' && (
            <div className="panel">
              {tune && <Player music={tune} cover={cover} />}
              {f.work && <button className="job" onClick={main}><Aperture size={18} busy /><span>{f.work.title}</span>{f.work.of > 0 && <em>{f.work.done}/{f.work.of}</em>}</button>}
              {answer && <div className="reply" aria-live="polite"><b>{answer.asked}</b>{answer.text ? <p>{answer.text}</p> : <Aperture size={22} busy />}</div>}
              <form onSubmit={(e) => { e.preventDefault(); ask() }}>
                <input autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="Bir şey sor" aria-label="Sor" />
                {text.trim() ? <button className="go" aria-label="Gönder"><ArrowUp size={18} /></button> : <button type="button" className="go dim" aria-label="Iris'i aç" onClick={main}><ArrowUpRight size={18} /></button>}
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
