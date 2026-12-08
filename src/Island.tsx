import { listen } from '@tauri-apps/api/event'
import { ArrowUp, ArrowUpRight, Bell, CalendarClock, Check, Copy, Hand, Layers, Pause, Play, SkipBack, SkipForward, Square, Timer } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type DragEvent } from 'react'
import { Aperture } from './Aperture'
import { feed, NO_FEED as EMPTY, please, type Reply } from './feed'
import { deeds, readGiven, type Given } from './files'
import { host, inApp } from './host'
import './float.css'

type Music = { title: string; artist: string; playing: boolean; at: number; end: number }
type Note = { title: string; body: string }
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

/** Time that runs down. */
function Left({ until, minutes, ring }: { until: number; minutes: number; ring?: boolean }) {
  const [, beat] = useState(0)
  useEffect(() => { const t = setInterval(() => beat((n) => n + 1), 1000); return () => clearInterval(t) }, [])
  const left = Math.max(0, (until - Date.now()) / 1000)
  return ring ? <i className="ring" style={{ '--k': `${100 - (left / (minutes * 60)) * 100}%` } as object} /> : <>{clock(Math.ceil(left))}</>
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
  const [answer, setAnswer] = useState<Reply | null>(null)
  const [given, setGiven] = useState<Given | null>(null)
  const [drop, setDrop] = useState(false)
  const input = useRef<HTMLInputElement>(null)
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
      listen<Reply>('iris-reply', ({ payload }) => { mine.current = !payload.done; setAnswer(payload); setGiven(null); setOpen(true) }),
      listen<boolean>('open', ({ payload }) => { setOpen(payload); if (payload) setTimeout(() => input.current?.focus(), 60) }),
    ] : []
    const blur = () => { if (!mine.current) setOpen(false) }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    const line = () => setNote(navigator.onLine ? { title: 'İnternet geri geldi', body: '' } : { title: 'İnternet gitti', body: 'Gelince haber veririm.' })
    addEventListener('online', line)
    addEventListener('offline', line)
    // Battery: told once at 20 and once at 10 percent.
    let low = 1
    type Cell = { level: number; charging: boolean; onlevelchange: unknown; onchargingchange: unknown }
    void (navigator as unknown as { getBattery?: () => Promise<Cell> }).getBattery?.().then((b) => {
      b.onlevelchange = () => { for (const n of [0.1, 0.2]) if (!b.charging && b.level <= n && low > n) { low = n; return setNote({ title: `Pil yüzde ${Math.round(b.level * 100)}`, body: 'Şarja takmanın zamanı.' }) } }
      b.onchargingchange = () => { if (b.charging) low = 1 }
    })
    const no = (e: Event) => e.preventDefault()
    addEventListener('blur', blur)
    addEventListener('keydown', key)
    addEventListener('contextmenu', no)
    if (import.meta.env.DEV) Object.assign(window, { isl: { setF, setMusic, setCover, setNote, setOpen, setAnswer, EMPTY } })
    return () => { clearInterval(beat); clearInterval(t); for (const o of off) void o.then((x) => x()); removeEventListener('blur', blur); removeEventListener('keydown', key); removeEventListener('contextmenu', no); removeEventListener('online', line); removeEventListener('offline', line) }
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
    if (!open || near || given || (answer && !answer.done)) return
    const t = setInterval(() => { if (!document.hasFocus()) setOpen(false) }, answer?.text ? 25_000 : 6000)
    return () => clearInterval(t)
  }, [open, near, answer, given])

  const tune = music && !(stale && !music.playing) ? music : null
  const minutes = f.next ? Math.round((+new Date(f.next.start) - +now) / 60_000) : 999
  const kind = f.voice ? 'voice' : f.ask ? 'ask' : open ? 'open' : note ? 'note' : f.busy ? 'busy' : f.work ? 'work' : f.focus ? 'focus' : minutes >= 0 && minutes <= 15 ? 'soon' : tune ? 'music' : near ? 'hello' : 'rest'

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
    setAnswer({ asked: q, text: '', done: false })
    setText('')
    please(given ? { do: 'given', text: q, shown: q, given } : { do: 'ask', text: q })
    setGiven(null)
  }
  const main = () => { setNote(null); setOpen(false); void host.showMain().catch(() => {}) }
  const press = () => {
    if (open) return
    if (kind === 'ask' && f.ask?.plain) return
    if (kind === 'note' || kind === 'ask') return main()
    setOpen(true)
  }

  const take = async (e: DragEvent) => {
    e.preventDefault()
    setDrop(false)
    const file = e.dataTransfer.files[0]
    if (!file) return
    setOpen(true)
    try { setGiven(await readGiven(file)); setAnswer(null) } catch (x) { setAnswer({ asked: file.name, text: (x as Error).message, done: true }) }
  }
  const width = { open: 400, voice: 330, ask: 380, focus: 150, soon: 260, note: 350, busy: 190, work: 270, music: 230, hello: 168, rest: 72 }[kind]
  const height = kind === 'rest' ? 9 : Math.max(tall, 36)
  return (
    <div className="island-stage">
      <div ref={pill} className={`island is-${kind}${drop ? ' is-drop' : ''}`} onDragOver={(e) => { e.preventDefault(); setDrop(true) }} onDragLeave={() => setDrop(false)} onDrop={(e) => void take(e)} style={{ width, height }} onPointerEnter={() => setNear(true)} onPointerLeave={() => setNear(false)} onClick={press} role={open ? undefined : 'button'} aria-label="Iris">
        <div ref={inner} className="island-in" key={kind} style={{ width }}>
          {kind === 'hello' && <div className="line"><Aperture size={18} /><span>{f.name}</span><em>{now.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}</em></div>}
          {kind === 'busy' && <div className="line"><Aperture size={20} busy /><span>Düşünüyorum</span><Wave on /></div>}
          {kind === 'work' && f.work && <div className="line"><Aperture size={20} busy /><span>{f.work.title}</span>{f.work.of > 0 && <em>{f.work.done}/{f.work.of}</em>}</div>}
          {kind === 'music' && tune && <div className="line"><Cover src={cover} /><span className="song">{tune.title}</span><Wave on={tune.playing} /></div>}
          {kind === 'ask' && f.ask && <div className="line tall"><Hand size={20} /><span><b>{f.ask.title}</b>{f.ask.detail}</span>{f.ask.plain ? <><button className="mini" onClick={() => please({ do: 'answer', yes: false })}>Hayır</button><button className="mini yes" onClick={() => please({ do: 'answer', yes: true })}>{f.ask.yes}</button></> : <button className="mini yes" onClick={main}>Gör</button>}</div>}
          {kind === 'focus' && f.focus && <div className="line"><Left ring {...f.focus} /><span>{f.focus.timer ? 'Süre' : 'Odak'}</span><em><Left {...f.focus} /></em></div>}
          {kind === 'soon' && f.next && <div className="line"><CalendarClock size={18} /><span>{f.next.title}</span><em>{minutes} dk</em></div>}
          {kind === 'note' && note && <div className="line tall"><Bell size={20} /><span><b>{note.title}</b>{note.body}</span></div>}
          {kind === 'voice' && f.voice && <div className="line tall voice-line"><Aperture size={26} busy={f.voice.mode === 'think'} open={f.voice.mode === 'hear' ? 0.9 : 0.5} /><span><b>{f.voice.mode === 'talk' ? f.name : SAYS[f.voice.mode] ?? ''}</b>{f.voice.mode === 'talk' ? f.voice.said : f.voice.mode === 'think' ? f.voice.heard : ''}</span><Wave on={f.voice.mode === 'hear' || f.voice.mode === 'talk'} /></div>}
          {kind === 'open' && (
            <div className="panel">
              <div className="glance"><b>{now.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}</b><span>{now.toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' })}{f.next ? <><br />{f.next.start.slice(11)} {f.next.title}</> : f.exam && <><br />{f.exam.title}: {f.exam.days ? `${f.exam.days} gün` : 'bugün'}</>}</span></div>
              {tune && <Player music={tune} cover={cover} />}
              {f.work && <button className="job" onClick={main}><Aperture size={18} busy /><span>{f.work.title}</span>{f.work.of > 0 && <em>{f.work.done}/{f.work.of}</em>}</button>}
              {answer && <div className="reply" aria-live="polite"><b>{answer.asked}</b>{answer.done ? answer.text && <button className="cp" aria-label="Kopyala" onClick={() => void navigator.clipboard.writeText(answer.text)}><Copy size={14} /></button> : <button className="cp" aria-label="Durdur" onClick={() => please({ do: 'stop' })}><Square size={12} fill="currentColor" /></button>}{answer.text ? <p>{answer.text}</p> : <Aperture size={22} busy />}</div>}
              {given && <div className="reply"><b>{given.name}</b><div className="chips">{deeds(given).map(([n, say]) => <button key={n} onClick={() => please({ do: 'given', text: say, shown: `${n}: ${given.name}`, given })}>{n}</button>)}</div></div>}
              {!answer && !given && f.tasks.length + f.habits.length > 0 && <div className="todo">
                {f.tasks.map((t) => <button key={t.id} onClick={() => please({ do: 'task', id: t.id })}><i /><span>{t.title}</span></button>)}
                {f.habits.map((h) => <button key={h.id} className={h.done ? 'on' : ''} onClick={() => please({ do: 'habit', id: h.id })}><i>{h.done && <Check size={12} strokeWidth={4} />}</i><span>{h.title}</span></button>)}
              </div>}
              <div className="chips">
                <button onClick={() => please({ do: 'focus', minutes: f.focus ? 0 : 25 })}><Timer size={14} />{f.focus ? <><Left {...f.focus} /> Bitir</> : '25 dk odak'}</button>
                {f.cards > 0 && <button onClick={() => { setOpen(false); please({ do: 'review' }) }}><Layers size={14} />{f.cards} kart</button>}
                {answer?.done && <button onClick={() => setAnswer(null)}>Temizle</button>}
              </div>
              <form onSubmit={(e) => { e.preventDefault(); ask() }}>
                <input ref={input} autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="Bir şey sor" aria-label="Sor" />
                {text.trim() ? <button className="go" aria-label="Gönder"><ArrowUp size={18} /></button> : <button type="button" className="go dim" aria-label="Iris'i aç" onClick={main}><ArrowUpRight size={18} /></button>}
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
