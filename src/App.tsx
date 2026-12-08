import { listen } from '@tauri-apps/api/event'
import { Activity, CalendarDays, GraduationCap, Download, Hammer, ListChecks, Mail, Menu, Pencil, Pin, PinOff, Plus, Settings, Trash2, UserRound, X } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { textOf, type ProviderId } from './ai'
import { useCloud } from './cloud'
import { GuestBar, keepMeeting } from './Friends'
import { learnSoon } from './memory'
import { plain } from './visuals/markup'
import { Aperture } from './Aperture'
import { eventsBetween, stamp } from './events'
import { CalendarPage } from './Calendar'
import { Rail } from './Dot'
import { cut } from './cut'
import { ChatView } from './Chat'
import { NewsBar } from './Account'
import { gated, host, inApp, leads, onWeb, whenSaved } from './host'
import { stop } from './agent'
import { keepInStep, touched } from './sync'
import { UpdateBar } from './Update'
import { MailPage } from './Mail'
import { FirstRun, MemoryPage, PlanPage, SettingsPage } from './Pages'
import { tick } from './jobs'
import { busy as working, pump, resume } from './work'
import { Shutter } from './Shutter'
import { Floats } from './Floats'
import { Film } from './Film'
import { dueCards } from './life'
import { SchoolPage } from './School'
import { YouPage } from './You'
import { tellPhone } from './phone'
import { deleteChat, editChat, getState, init, isWork, MAIN, openChat, patch, saveSettings, saveTasks, useIris, type Chat, type View } from './store'
import { Voice } from './Voice'
import { Workshop } from './Workshop'

async function exportChat(c: Chat) {
  await openChat(c.id)
  const me = getState().settings.name || 'Ben'
  const said = getState().messages[c.id].filter((m) => m.role !== 'tool' && !m.hidden && textOf(m))
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([`# ${c.title}\n\n`, said.map((m) => `**${m.role === 'user' ? me : 'Iris'}:** ${plain(textOf(m))}`).join('\n\n'), '\n'], { type: 'text/markdown' }))
  a.download = `${c.title.replace(/[^\p{L}\p{N} ]/gu, '').trim() || 'konusma'}.md`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

function ChatRow({ c }: { c: Chat }) {
  const current = useIris((s) => s.current === c.id && s.view === 'chat')
  const busy = useIris((s) => !!s.running[c.id])
  const [edit, setEdit] = useState(false)
  const [sure, setSure] = useState(false)
  if (edit)
    return (
      <li>
        <input className="rename" autoFocus defaultValue={c.title} aria-label="Yeni ad" onBlur={(e) => { editChat(c.id, { title: e.target.value.trim() || c.title }); setEdit(false) }}
          onKeyDown={(e) => { if (e.key === 'Escape') e.currentTarget.value = c.title; if (e.key === 'Escape' || e.key === 'Enter') e.currentTarget.blur() }} />
      </li>
    )
  const tool = (label: string, icon: ReactNode, act: () => void) => <button aria-label={label} title={label} onClick={act}>{icon}</button>
  return (
    <li className={current ? 'current' : ''} onMouseLeave={() => setSure(false)}>
      <button className="title" aria-current={current} onClick={() => cut(() => openChat(c.id))}>{busy && <Aperture size={14} busy />}{c.pinned && <Pin size={12} />}{c.workshop && <Hammer size={13} aria-label="Atölye" />}<span>{c.title}</span></button>
      <span className="tools">
        {sure ? (
          <button className="danger" autoFocus onBlur={() => setSure(false)} onClick={() => deleteChat(c.id)}>Sil?</button>
        ) : (
          <>
            {tool(c.pinned ? 'Sabitlemeyi kaldır' : 'Sabitle', c.pinned ? <PinOff size={14} /> : <Pin size={14} />, () => editChat(c.id, { pinned: !c.pinned }))}
            {tool('Yeniden adlandır', <Pencil size={14} />, () => setEdit(true))}
            {tool('Dışa aktar', <Download size={14} />, () => void exportChat(c))}
            {tool('Sil', <Trash2 size={14} />, () => setSure(true))}
          </>
        )}
      </span>
    </li>
  )
}

function Sidebar() {
  const chats = useIris((s) => s.chats)
  const view = useIris((s) => s.view)
  const due = useIris((s) => s.tasks.filter((t) => !t.done).length)
  const unread = useIris((s) => s.settings.unread)
  const cards = useIris((s) => dueCards(s.life).length)
  const main = useIris((s) => s.current === MAIN && s.view === 'chat')
  const busy = useIris((s) => !!s.running[MAIN])
  const asks = useIris((s) => Object.keys(s.asks).length)
  const nick = useIris((s) => s.settings.nick) || 'Iris'
  const [find, setFind] = useState('')
  const q = find.toLocaleLowerCase('tr')
  const shown = chats.filter((c) => c.title.toLocaleLowerCase('tr').includes(q)).sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.at - a.at)
  const nav = (v: View, label: string, icon: ReactNode, extra = 0) => <button aria-label={label} title={label} aria-current={view === v} onClick={() => cut(() => patch({ view: v }))}>{icon}<span>{label}</span>{extra > 0 && <b>{extra}</b>}</button>
  return (
    <nav className="sidebar" aria-label="Ana menü">
      <button className="brand" aria-label={unread + asks ? `${nick}, ${unread + asks} yeni` : nick} aria-current={main} onClick={() => cut(() => openChat(MAIN))}><Aperture size={28} busy={busy} /><span>{nick}</span>{unread + asks > 0 && <b>{unread + asks}</b>}</button>
      <button className="new" aria-label="Yeni konuşma" title="Yeni konuşma" onClick={() => cut(() => openChat(null))}><Plus size={18} /><span>Yeni konuşma</span></button>
      {!onWeb && <button aria-label="Atölye" title="Atölye: dosyalar ve kod" onClick={() => cut(() => openChat(null).then(() => patch({ workshopOpen: true })))}><Hammer size={18} strokeWidth={1.75} /><span>Atölye</span></button>}
      <input className="find" type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Ara" aria-label="Konuşmalarda ara" />
      <ul className="chats">{shown.map((c) => <ChatRow key={c.id} c={c} />)}</ul>
      <div className="nav">
        {!onWeb && nav('mail', 'Posta', <Mail size={18} strokeWidth={1.75} />)}
        {nav('calendar', 'Takvim', <CalendarDays size={18} strokeWidth={1.75} />)}
        {nav('plan', 'Plan', <ListChecks size={18} strokeWidth={1.75} />, due)}
        {nav('school', 'Okul', <GraduationCap size={18} strokeWidth={1.75} />, cards)}
        {nav('you', 'Sen', <UserRound size={18} strokeWidth={1.75} />)}
        {nav('settings', 'Ayarlar', <Settings size={18} strokeWidth={1.75} />)}
      </div>
    </nav>
  )
}

/** In a game or a film nothing pops up; what has its time goes to the phone, if there is one. */
async function urge(text: string) {
  if (await host.userBusy().catch(() => false)) tellPhone(text)
  await host.notify('Iris', text).catch(() => {})
}

function remind() {
  const { tasks } = getState()
  const now = tasks.filter((t) => !t.done && !t.notified && t.due && new Date(t.due) <= new Date())
  if (!now.length) return
  saveTasks(tasks.map((t) => (now.includes(t) ? { ...t, notified: true } : t)))
  for (const t of now) void urge(t.title)
}

const AHEAD = 10 * 60_000
const told = new Set<string>()
/** Iris's own calendar; Google reminds people itself. */
async function remindEvents() {
  if (getState().settings.calendar !== 'iris') return
  const now = new Date()
  for (const e of await eventsBetween(stamp(now), stamp(new Date(+now + AHEAD)))) {
    const key = `${e.id} ${e.start}`
    if (e.task || e.allDay || told.has(key) || e.start < stamp(now)) continue
    told.add(key)
    void urge(`${e.start.slice(11)} ${e.title}`)
  }
}

/** Another device changed something. */
function heard(name: string) {
  if (name !== 'works' || !leads()) return
  // Stopped from the phone.
  for (const w of getState().works) if (w.state === 'stopped' && getState().running[w.id]) stop(w.id)
  pump()
}

const WIDE = matchMedia('(min-width: 1100px)')

/** The panel beside Iris, or the button that opens it. */
function Side() {
  const shown = useIris((s) => s.settings.rail)
  const asks = useIris((s) => Object.keys(s.asks).length)
  const count = useIris((s) => Object.keys(s.asks).length + s.works.filter((w) => w.state !== 'waiting' && working(w)).length)
  const [wide, setWide] = useState(WIDE.matches)
  const [drawer, setDrawer] = useState(false)
  useEffect(() => { const f = () => setWide(WIDE.matches); WIDE.addEventListener('change', f); return () => WIDE.removeEventListener('change', f) }, [])
  const set = (on: boolean) => (wide ? saveSettings({ rail: on }) : setDrawer(on))
  // A question opens it, where it covers nothing.
  useEffect(() => { if (asks && WIDE.matches) saveSettings({ rail: true }) }, [asks])
  useEffect(() => {
    if (wide || !drawer) return
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setDrawer(false) }
    addEventListener('keydown', esc)
    return () => removeEventListener('keydown', esc)
  }, [wide, drawer])
  if (wide ? shown : drawer) return <Rail close={() => set(false)} />
  return <button className="rail-open" onClick={() => set(true)}><Activity size={16} /> Etkinlik{count > 0 && <b>{count}</b>}</button>
}

export function App() {
  const loaded = useIris((s) => s.loaded)
  const ready = useIris((s) => s.settings.ready)
  const view = useIris((s) => s.view)
  const workshop = useIris((s) => s.workshopOpen)
  const [broken, setBroken] = useState('')
  useEffect(() => {
    let end = () => {}
    if (gated) whenSaved(touched)
    void init().then(() => { if (gated) end = keepInStep(heard) }).then(resume).then(() => learnSoon(MAIN)).catch((e) => setBroken(String(e)))
    const t = setInterval(() => { if (!getState().loaded) return; remind(); void remindEvents(); if (leads()) void tick() }, 15_000)
    const hid = inApp ? listen('hidden', () => {
      if (getState().settings.toldHidden) return
      saveSettings({ toldHidden: true })
      void host.notify('Iris arkada çalışıyor', 'Saatin yanındaki turuncu simgeden açarsın. Sağ tıklayıp tamamen kapatabilirsin.').catch(() => {})
    }) : null
    const focus = () => { const s = getState(); if (s.settings.unread && s.current === MAIN && s.view === 'chat') saveSettings({ unread: 0 }) }
    addEventListener('focus', focus)
    return () => { end(); clearInterval(t); void hid?.then((f) => f()); removeEventListener('focus', focus) }
  }, [])
  const background = useIris((s) => s.settings.background)
  const autostart = useIris((s) => s.settings.autostart && s.settings.ready)
  useEffect(() => { if (loaded) void host.stay(background, autostart).catch((e) => console.error('stay', e)) }, [loaded, background, autostart])
  // The owner set it up for them: it thinks with that, unless they brought a key of their own.
  const family = useCloud((c) => (gated && c.access?.family ? `${c.access.family.provider} ${c.access.family.model}` : ''))
  useEffect(() => {
    const [provider, model] = family.split(' ') as [ProviderId, string]
    const now = getState().settings
    if (!loaded || !family || (now.provider === provider && now.model === model)) return
    void host.hasKey(now.provider).then((own) => { if (!own) saveSettings({ provider, model }) }).catch(() => {})
  }, [loaded, family])
  useEffect(() => { if (loaded && gated) return keepMeeting() }, [loaded])
  const talking = useIris((s) => s.talking)
  // On a phone the menu lies over everything and goes away once something was chosen.
  const [menu, setMenu] = useState(false)
  const current = useIris((s) => s.current)
  useEffect(() => setMenu(false), [view, current])
  const film = useIris((s) => s.film)
  const name = useIris((s) => s.settings.name)
  const look = useIris((s) => s.settings.look)
  const side = useIris((s) => s.settings.met && s.view === 'chat' && (s.current === MAIN || isWork(s.current)))
  if (broken) return <div className="fatal"><p>Iris verilerini açamadı: {broken}</p><button onClick={() => location.reload()}>Tekrar dene</button></div>
  if (!loaded) return null
  if (!ready) return <FirstRun />
  return (
    <div className={view === 'mail' || view === 'calendar' ? 'app compact' : 'app'} data-look={look} data-menu={menu || undefined}>
      <button className="menu-open" aria-label={menu ? 'Menüyü kapat' : 'Menü'} aria-expanded={menu} onClick={() => setMenu(!menu)}>{menu ? <X size={22} /> : <Menu size={22} />}</button>
      <div className="menu-shade" onClick={() => setMenu(false)} />
      <Sidebar />
      <main>{gated && <NewsBar />}{gated && <GuestBar />}{view === 'chat' ? <ChatView /> : view === 'mail' ? <MailPage /> : view === 'calendar' ? <CalendarPage /> : view === 'school' ? <SchoolPage /> : view === 'you' ? <YouPage /> : view === 'memory' ? <MemoryPage /> : view === 'plan' ? <PlanPage /> : <SettingsPage />}</main>
      {workshop && view === 'chat' && <Workshop />}
      {side && <Side />}
      {talking && <Voice />}
      {film && <Film kind={film} />}
      {!onWeb && <Floats />}
      {inApp && <UpdateBar />}
      <Shutter name={name} />
    </div>
  )
}
