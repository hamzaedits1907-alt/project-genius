import { ChevronLeft, ChevronRight, Plus, X } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import { addDays, day, deleteEvent, eventsBetween, lanes, saveEvent, stamp, weekStart, type Event, type Repeat, type Shown } from './events'
import { clean, GoogleConnect, SourceSwitch } from './Connect'
import { host, onWeb } from './host'
import { getState, patch, saveSettings, useIris } from './store'

const HOUR = 48
const HOURS = Array.from({ length: 24 }, (_, i) => i)
const tr = (d: Date, o: Intl.DateTimeFormatOptions) => d.toLocaleDateString('tr-TR', o)
const time = (s: string) => s.slice(11)
const minutes = (s: string) => +s.slice(11, 13) * 60 + +s.slice(14, 16)
const monthGrid = (d: Date) => weekStart(new Date(d.getFullYear(), d.getMonth(), 1))

type Draft = Omit<Event, 'id'> & { id?: string }

function Editor({ start, google, close }: { start: Draft; google: boolean; close: () => void }) {
  const [e, setE] = useState(start)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const box = useRef<HTMLDialogElement>(null)
  useEffect(() => box.current?.showModal(), [])
  const set = (p: Partial<Draft>) => setE((x) => ({ ...x, ...p }))
  // The form shows the last day itself; what is saved ends at the next midnight.
  const lastDay = e.allDay ? day(addDays(new Date(e.end), -1)) : ''
  const moveStart = (s: string) => {
    if (!s) return
    const length = Date.parse(e.end + 'Z') - Date.parse(e.start + 'Z')
    set({ start: s, end: new Date(Date.parse(s + 'Z') + length).toISOString().slice(0, 16) })
  }
  const allDay = (on: boolean) => {
    const d = e.start.slice(0, 10)
    set(on ? { allDay: true, start: `${d}T00:00`, end: `${day(addDays(new Date(`${d}T00:00`), 1))}T00:00` } : { allDay: false, start: `${d}T09:00`, end: `${d}T10:00` })
  }
  const attempt = async (work: () => Promise<void>) => {
    setBusy(true)
    try {
      await work()
      close()
    } catch (x) {
      setNote(clean(x))
      setBusy(false)
    }
  }
  return (
    <dialog ref={box} className="editor" aria-label="Etkinlik" onClose={close} onMouseDown={(x) => x.target === box.current && close()}>
      <form className="form" onSubmit={(x: FormEvent) => { x.preventDefault(); void attempt(() => saveEvent({ ...e, title: e.title.trim() })) }}>
        <button type="button" className="icon shut" aria-label="Kapat" onClick={close}><X size={18} /></button>
        <input className="title-in" autoFocus required placeholder="Başlık ekle" aria-label="Başlık" value={e.title} onChange={(x) => set({ title: x.target.value })} />
        <label className="check"><input type="checkbox" checked={!!e.allDay} onChange={(x) => allDay(x.target.checked)} />Tüm gün</label>
        {e.allDay ? (
          <div className="pair">
            <input type="date" required aria-label="İlk gün" value={e.start.slice(0, 10)} onChange={(x) => x.target.value && moveStart(`${x.target.value}T00:00`)} />
            <input type="date" required aria-label="Son gün" min={e.start.slice(0, 10)} value={lastDay} onChange={(x) => x.target.value && set({ end: `${day(addDays(new Date(`${x.target.value}T00:00`), 1))}T00:00` })} />
          </div>
        ) : (
          <div className="pair">
            <input type="datetime-local" required aria-label="Başlangıç" value={e.start} onChange={(x) => moveStart(x.target.value)} />
            <input type="datetime-local" required aria-label="Bitiş" min={e.start} value={e.end} onChange={(x) => x.target.value && set({ end: x.target.value })} />
          </div>
        )}
        {!(google && e.id) && (
          <select aria-label="Tekrar" value={e.repeat ?? ''} onChange={(x) => set({ repeat: (x.target.value || undefined) as Repeat | undefined })}>
            <option value="">Tekrarlanmaz</option><option value="daily">Her gün</option><option value="weekly">Her hafta</option><option value="monthly">Her ay</option><option value="yearly">Her yıl</option>
          </select>
        )}
        {e.id && e.repeat && <small>Değişiklik tüm tekrarlara uygulanır.</small>}
        <input placeholder="Konum ekle" aria-label="Konum" value={e.place ?? ''} onChange={(x) => set({ place: x.target.value })} />
        <textarea rows={3} placeholder="Açıklama ekle" aria-label="Açıklama" value={e.notes ?? ''} onChange={(x) => set({ notes: x.target.value })} />
        {note && <p role="alert" className="bad">{note}</p>}
        <div className="row">{e.id && <button type="button" className="quiet" disabled={busy} onClick={() => void attempt(() => deleteEvent(e.id!))}>Sil</button>}<span className="grow" /><button className="primary" disabled={busy}>Kaydet</button></div>
      </form>
    </dialog>
  )
}

function MiniMonth({ at, pick }: { at: Date; pick: (d: Date) => void }) {
  const [month, setMonth] = useState(at)
  useEffect(() => setMonth(at), [+at])
  const first = monthGrid(month)
  const step = (n: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1))
  return (
    <div className="mini">
      <header><strong>{tr(month, { month: 'long', year: 'numeric' })}</strong><button className="icon" aria-label="Önceki ay" onClick={() => step(-1)}><ChevronLeft size={16} /></button><button className="icon" aria-label="Sonraki ay" onClick={() => step(1)}><ChevronRight size={16} /></button></header>
      <div className="mini-grid">
        {Array.from({ length: 7 }, (_, i) => <span key={i}>{tr(addDays(first, i), { weekday: 'narrow' })}</span>)}
        {Array.from({ length: 42 }, (_, i) => {
          const d = addDays(first, i)
          return <button key={i} aria-label={tr(d, { dateStyle: 'long' })} aria-pressed={day(d) === day(at)} className={`${d.getMonth() !== month.getMonth() ? 'far' : ''} ${day(d) === day(new Date()) ? 'today' : ''}`} onClick={() => pick(d)}>{d.getDate()}</button>
        })}
      </div>
    </div>
  )
}

const on = (e: Shown, d: string) => e.start.slice(0, 10) <= d && (e.end.slice(0, 10) > d || (e.end.slice(0, 10) === d && (time(e.end) !== '00:00' || e.start === e.end)))
/** All-day things, and those longer than a day, go above the hours. */
const tall = (e: Shown) => e.allDay || Date.parse(e.end) - Date.parse(e.start) >= 86_400_000

type GridProps = { days: Date[]; events: Shown[]; now: Date; create: (d: Draft) => void; edit: (e: Shown) => void; goDay: (d: Date) => void }

function Hours({ days, events, now, create, edit, goDay }: GridProps) {
  const scroll = useRef<HTMLDivElement>(null)
  useEffect(() => { scroll.current?.scrollTo(0, 7 * HOUR) }, [])
  const cols = { '--days': days.length } as CSSProperties
  return (
    <div className="hours" ref={scroll} style={cols}>
      <div className="hours-head">
        <span />
        {days.map((d) => (
          <div key={+d} className={day(d) === day(now) ? 'today' : ''}>
            <button className="date" aria-label={tr(d, { weekday: 'long', day: 'numeric', month: 'long' })} onClick={() => goDay(d)}><small>{tr(d, { weekday: 'short' })}</small><b>{d.getDate()}</b></button>
            {events.filter((e) => tall(e) && on(e, day(d))).map((e) => <button key={e.id} className="chip" onClick={() => edit(e)}>{e.title}</button>)}
          </div>
        ))}
      </div>
      <div className="hours-body">
        <div className="gutter">{HOURS.map((h) => <span key={h} style={{ top: h * HOUR }}>{h ? `${String(h).padStart(2, '0')}:00` : ''}</span>)}</div>
        {days.map((d) => {
          const key = day(d)
          const mine = events.filter((e) => !tall(e) && on(e, key)).map((e) => ({ e, from: e.start.slice(0, 10) < key ? 0 : minutes(e.start), to: e.end.slice(0, 10) > key ? 1440 : minutes(e.end) }))
          return (
            <div
              key={key}
              className="day"
              onClick={(x) => {
                if (x.target !== x.currentTarget) return
                const half = Math.floor((x.clientY - x.currentTarget.getBoundingClientRect().top) / (HOUR / 2))
                const s = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, Math.min(Math.max(half, 0), 46) * 30)
                create({ title: '', start: stamp(s), end: stamp(new Date(+s + 3_600_000)) })
              }}
            >
              {lanes(mine).map(({ e, from, to, lane, of }) => (
                <button key={e.id} className={`block ${e.task ? 'task' : ''}`} style={{ top: (from / 60) * HOUR, height: Math.max(((to - from) / 60) * HOUR - 2, 22), left: `${(lane / of) * 100}%`, width: `calc(${100 / of}% - 4px)` }} onClick={() => edit(e)}>
                  <b>{e.title}</b><span>{time(e.start)}-{time(e.end)}{e.place ? `, ${e.place}` : ''}</span>
                </button>
              ))}
              {key === day(now) && <i className="now" style={{ top: ((now.getHours() * 60 + now.getMinutes()) / 60) * HOUR }} />}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function Month({ at, days, events, now, create, edit, goDay }: GridProps & { at: Date }) {
  return (
    <div className="month">
      {days.slice(0, 7).map((d) => <span key={+d} className="name">{tr(d, { weekday: 'short' })}</span>)}
      {days.map((d) => {
        const key = day(d)
        const mine = events.filter((e) => on(e, key))
        return (
          <div key={key} className={`cell ${d.getMonth() !== at.getMonth() ? 'far' : ''} ${key === day(now) ? 'today' : ''}`} onClick={(x) => x.target === x.currentTarget && create({ title: '', start: `${key}T09:00`, end: `${key}T10:00` })}>
            <button className="date" aria-label={tr(d, { dateStyle: 'long' })} onClick={() => goDay(d)}>{d.getDate()}</button>
            {mine.slice(0, mine.length > 3 ? 2 : 3).map((e) => <button key={e.id} className={`chip ${tall(e) ? '' : 'dot'} ${e.task ? 'task' : ''}`} onClick={() => edit(e)}>{!tall(e) && <time>{time(e.start)}</time>}{e.title}</button>)}
            {mine.length > 3 && <button className="more" onClick={() => goDay(d)}>{mine.length - 2} tane daha</button>}
          </div>
        )
      })}
    </div>
  )
}

type View = 'day' | 'week' | 'month'

export function CalendarPage() {
  const google = useIris((s) => s.settings.calendar === 'google')
  const view = useIris((s) => s.settings.calendarView)
  const version = useIris((s) => s.calendarVersion)
  const tasks = useIris((s) => s.tasks)
  const [at, setAt] = useState(() => new Date())
  const [now, setNow] = useState(() => new Date())
  const [events, setEvents] = useState<Shown[]>([])
  const [ok, setOk] = useState(!google)
  const [editing, setEditing] = useState<Draft | null>(null)
  const [note, setNote] = useState('')
  const [again, setAgain] = useState(0)

  const first = view === 'month' ? monthGrid(at) : view === 'week' ? weekStart(at) : new Date(at.getFullYear(), at.getMonth(), at.getDate())
  const days = Array.from({ length: view === 'month' ? 42 : view === 'week' ? 7 : 1 }, (_, i) => addDays(first, i))
  const from = `${day(first)}T00:00`
  const to = `${day(addDays(first, days.length))}T00:00`

  useEffect(() => {
    const t = setInterval(() => { setNow(new Date()); if (!document.hidden) setAgain((n) => n + 1) }, 60_000)
    return () => clearInterval(t)
  }, [])
  useEffect(() => {
    let live = true
    void (async () => {
      const joined = !google || !!(await host.googleStatus().catch(() => null))?.email
      if (!live) return
      setOk(joined)
      if (!joined) return
      try {
        const got = await eventsBetween(from, to)
        if (live) { setEvents(got); setNote('') }
      } catch (e) {
        if (live && clean(e) === 'not-connected') setOk(false)
        else if (live) setNote(clean(e))
      }
    })()
    return () => { live = false }
  }, [google, from, to, version, tasks, again])

  const step = (n: number) => setAt(view === 'month' ? new Date(at.getFullYear(), at.getMonth() + n, 1) : addDays(at, n * (view === 'week' ? 7 : 1)))
  const goDay = (d: Date) => { setAt(d); saveSettings({ calendarView: 'day' }) }
  const create = () => {
    const s = new Date(at.getFullYear(), at.getMonth(), at.getDate(), new Date().getHours() + 1)
    setEditing({ title: '', start: stamp(s), end: stamp(new Date(+s + 3_600_000)) })
  }
  const edit = (e: Shown) => {
    if (e.task) return patch({ view: 'plan' })
    const saved = google ? e : getState().events.find((x) => x.id === e.seriesId)
    if (saved) setEditing({ id: saved.id, title: saved.title, start: saved.start, end: saved.end, allDay: saved.allDay, place: saved.place, notes: saved.notes, repeat: saved.repeat })
  }
  const grid = { days, events, now, create: setEditing, edit, goDay }

  return (
    <section className={ok ? 'suite' : 'suite bare'}>
      <header className="suite-top">
        <h1>Takvim</h1>
        {ok && (
          <>
            <button onClick={() => setAt(new Date())}>Bugün</button>
            <span className="steps"><button className="icon" aria-label="Geri" onClick={() => step(-1)}><ChevronLeft size={20} /></button><button className="icon" aria-label="İleri" onClick={() => step(1)}><ChevronRight size={20} /></button></span>
            <strong className="period" aria-live="polite">{tr(view === 'week' ? addDays(first, 3) : at, view === 'day' ? { day: 'numeric', month: 'long', year: 'numeric' } : { month: 'long', year: 'numeric' })}</strong>
          </>
        )}
        <span className="grow" />
        {ok && <select className="view" aria-label="Görünüm" value={view} onChange={(e) => saveSettings({ calendarView: e.target.value as View })}><option value="day">Gün</option><option value="week">Hafta</option><option value="month">Ay</option></select>}
        {!onWeb && <SourceSwitch which="calendar" />}
      </header>
      {!ok ? (
        <GoogleConnect onDone={() => setAgain((n) => n + 1)} />
      ) : (
        <>
          <aside className="suite-side"><button className="create" onClick={create}><Plus size={22} strokeWidth={1.75} />Oluştur</button><MiniMonth at={at} pick={setAt} /></aside>
          <div className="suite-main">{note && <p role="alert" className="bad">{note}</p>}{view === 'month' ? <Month at={at} {...grid} /> : <Hours {...grid} />}</div>
        </>
      )}
      {editing && <Editor start={editing} google={google} close={() => setEditing(null)} />}
    </section>
  )
}
