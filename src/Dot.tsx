// What Iris does on its own, where the person can see it, steer it and stop it.
import { ArrowLeft, ArrowUpRight, BookOpen, Check, GraduationCap, MapPin, Pause, Play, Search, Square, Tag, Trash2, X } from 'lucide-react'
import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { type Msg } from './ai'
import { Approval, doing } from './Chat'
import { cut } from './cut'
import { drive } from './drive'
import { handBack, takeOver } from './browser'
import { host } from './host'
import { editWatch } from './watch'
import { busy, deleteWork, goOn, pause, startWork, stopWork, tellWork } from './work'
import { MAIN, openChat, patch, saveJobs, saveWatches, useIris, type Job, type Watch, type Work } from './store'

const Orb = lazy(() => import('./Orb'))
const NONE: Msg[] = []

const when = (t: number | string) => {
  const d = new Date(t)
  const days = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86_400_000)
  const time = d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })
  if (Math.abs(days) <= 1) return `${['Dün', 'Bugün', 'Yarın'][days + 1]} ${time}`
  return d.toLocaleString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}
const STATE: Record<Work['state'], string> = { queued: 'Sırada', running: 'Çalışıyorum', waiting: 'Seni bekliyor', done: 'Bitti', failed: 'Olmadı', stopped: 'Durduruldu' }

/** What it is at right now, in words. */
function useStep(w: Work): string {
  const msgs = useIris((s) => s.messages[w.id]) ?? NONE
  if (w.state !== 'running') return STATE[w.state]
  return w.plan?.[w.done ?? 0] ?? doing(msgs)
}

function Progress({ w }: { w: Work }) {
  if (!w.plan) return <div className="progress"><i className={w.state === 'running' ? 'go-on' : w.state === 'done' ? 'full' : ''} /></div>
  return <div className="progress" role="progressbar" aria-label={w.title} aria-valuemax={w.plan.length} aria-valuenow={w.done ?? 0}>{w.plan.map((p, i) => <i key={i} title={p} className={i < (w.done ?? 0) ? 'full' : i === (w.done ?? 0) && w.state === 'running' ? 'go-on' : ''} />)}</div>
}

const open = (id: string) => cut(() => openChat(id))

/** A job as a card in the conversation. */
export function WorkCard({ id }: { id: string }) {
  const w = useIris((s) => s.works.find((x) => x.id === id))
  if (!w) return <p className="did">Bu iş silindi.</p>
  return <Card w={w} />
}
function Card({ w }: { w: Work }) {
  const step = useStep(w)
  return (
    <button className={`work-card ${w.state}`} onClick={() => open(w.id)}>
      <strong>{w.title}</strong><ArrowUpRight size={18} aria-hidden />
      <span>{step}</span>
      <Progress w={w} />
    </button>
  )
}

/** The top of a job's own page. */
export function WorkHead({ w }: { w: Work }) {
  const [sure, setSure] = useState(false)
  return (
    <header className="work-head">
      <div className="row">
        <button className="icon" aria-label="Geri" title="Geri" onClick={() => open(MAIN)}><ArrowLeft size={18} /></button>
        <h2>{w.title}</h2>
        <span className={`state ${w.state}`}>{STATE[w.state]}</span>
        <span className="grow" />
        {busy(w) ? <button onClick={() => stopWork(w.id)}>Durdur</button> : w.state !== 'done' && <button onClick={() => tellWork(w.id, 'Devam et.')}>Devam et</button>}
        <button className={sure ? 'danger' : 'icon'} aria-label="İşi sil" title="İşi sil" onBlur={() => setSure(false)} onClick={() => (sure ? cut(() => deleteWork(w.id)) : setSure(true))}>{sure ? 'Silinsin mi?' : <Trash2 size={16} />}</button>
      </div>
      <details className="goal"><summary>Görev</summary><p>{w.goal}</p></details>
      {w.plan && <ol className="steps">{w.plan.map((p, i) => { const d = w.done ?? 0; return <li key={i} className={i < d ? 'full' : i === d && busy(w) ? 'cur' : ''}><i>{i < d && <Check size={11} strokeWidth={3.5} />}</i>{p}</li> })}</ol>}
    </header>
  )
}

/** What Iris sees in its browser, and the way to take it over. */
function Browser() {
  const b = useIris((s) => s.browsing)!
  const [shot, setShot] = useState('')
  useEffect(() => {
    let over = false
    const look = async () => {
      if (!document.hidden) { const s = await host.browserShot().catch(() => ''); if (!over) setShot(s) }
      if (!over) t = setTimeout(look, 1500)
    }
    let t = setTimeout(look, 0)
    return () => { over = true; clearTimeout(t) }
  }, [])
  const site = (() => { try { return new URL(b.url).hostname.replace(/^www\./, '') } catch { return 'Tarayıcı açılıyor' } })()
  return (
    <div className="browser">
      <div className="browser-view">{shot ? <img src={shot} alt={b.title} /> : <span>{b.url ? 'Bu sayfada gizli alan var, görüntüsünü almıyorum.' : 'Açılıyor'}</span>}</div>
      <div className="row"><span className="site">{site}</span><span className="grow" />{b.held ? <button className="primary" onClick={handBack}>Iris'e geri ver</button> : <button onClick={takeOver} disabled={!b.url}>Devral</button>}</div>
    </div>
  )
}

function Running({ w }: { w: Work }) {
  const step = useStep(w)
  const here = useIris((s) => s.browsing?.by === w.id)
  return (
    <li className={`item ${w.state}`}>
      <button className="main" onClick={() => open(w.id)}><strong>{w.title}</strong><span>{step}</span></button>
      <button className="icon" aria-label={`Durdur: ${w.title}`} title="Durdur" onClick={() => stopWork(w.id)}><Square size={13} fill="currentColor" /></button>
      <Progress w={w} />
      {here && <Browser />}
    </li>
  )
}

function Line({ seen }: { seen: Watch['seen'] }) {
  const n = seen.flatMap((x) => (x.number == null ? [] : [x.number]))
  if (n.length < 2) return null
  const [lo, hi] = [Math.min(...n), Math.max(...n)]
  const at = (v: number, i: number) => `${(i / (n.length - 1)) * 92 + 4},${hi === lo ? 14 : 25 - ((v - lo) / (hi - lo)) * 22}`
  const [x, y] = at(n.at(-1)!, n.length - 1).split(',')
  return <svg className="line" viewBox="0 0 100 28" width="100" height="28" aria-hidden><polyline points={n.map(at).join(' ')} /><circle cx={x} cy={y} r="3" /></svg>
}

function Watching({ w }: { w: Watch }) {
  const all = useIris((s) => s.watches)
  return (
    <li className="item watch">
      <div className="main">
        {w.url ? <a href={w.url} onClick={(e) => { e.preventDefault(); void host.openUrl(w.url!).catch(() => {}) }}>{w.what}</a> : <strong>{w.what}</strong>}
        {w.seen.length > 0 && <div className="value"><b>{w.seen.at(-1)!.value}</b><Line seen={w.seen} /></div>}
        <span>{w.paused ? 'Durduruldu' : `Sıradaki bakış: ${w.next <= Date.now() ? 'birazdan' : when(w.next).toLocaleLowerCase('tr')}`}</span>
      </div>
      <button className="icon" aria-label={w.paused ? 'Devam et' : 'Duraklat'} title={w.paused ? 'Devam et' : 'Duraklat'} onClick={() => editWatch(w.id, w.paused ? { paused: false, fails: 0, next: Date.now() } : { paused: true })}>{w.paused ? <Play size={15} /> : <Pause size={15} />}</button>
      <button className="icon" aria-label="Takibi bırak" title="Takibi bırak" onClick={() => saveWatches(all.filter((x) => x.id !== w.id))}><Trash2 size={15} /></button>
    </li>
  )
}

const REPEAT = { daily: 'her gün', weekdays: 'hafta içi', weekly: 'her hafta' }
function Later({ j }: { j: Job }) {
  const all = useIris((s) => s.jobs)
  return (
    <li className="item">
      <div className="main"><strong>{j.id === 'sabah' ? 'Sabah özeti' : j.about}</strong><span>{when(j.at)}{j.repeat && `, ${REPEAT[j.repeat]}`}</span></div>
      <button className="icon" aria-label="Sil" title="Sil" onClick={() => saveJobs(all.filter((x) => x.id !== j.id))}><Trash2 size={15} /></button>
    </li>
  )
}

const Section = ({ title, children, all }: { title: string; children: ReactNode; all?: ReactNode }) => <section><header><h3>{title}</h3>{all}</header><ul>{children}</ul></section>

/** Jobs that are ready to go: one answer and it starts. */
const READY: { name: string; icon: typeof Tag; ask: string; goal: (x: string) => string }[] = [
  { name: 'En ucuzunu bul', icon: Tag, ask: 'Ne alacaksın?', goal: (x) => `${x} için şu an Türkiye'deki en ucuz güvenilir fiyatı bul. En az üç satıcıyı karşılaştır (fiyat, kargo, satıcı güvenilir mi), tam o ürün olduğundan emin ol. Sonuç: tek cümlede nereden kaça alınmalı, sonra küçük bir tablo ve linkler.` },
  { name: 'Sınav planı yap', icon: GraduationCap, ask: 'Hangi sınav, ne zaman, konular ne?', goal: (x) => `Şu sınav için çalışma planı hazırla: ${x}. Bugünden sınava kadar gün gün, her güne gerçekçi süre, zor konular önce, tekrar günleri ve son gün hafif. Takvimde dolu olan zamanlara bak. Planı belge olarak kaydet; mesajda sadece ilk üç gün ve püf noktası olsun.` },
  { name: 'Ödevime kaynak bul', icon: BookOpen, ask: 'Ödevin konusu ne?', goal: (x) => `Şu ödev için güvenilir kaynak bul: ${x}. Beş kadar iyi kaynak (önce Türkçe, ansiklopedi, üniversite, resmî kurum), her biri için ne işe yaradığı tek cümle ve link. Ödevi yazma; nasıl bölümleyeceğini üç dört maddeyle öner. Belge olarak da kaydet.` },
  { name: 'Araştır, özetle', icon: Search, ask: 'Neyi merak ediyorsun?', goal: (x) => `Şunu araştır ve özetle: ${x}. Birden çok güvenilir kaynağa bak, çelişen yerleri söyle. Sonuç: önce cevap, sonra en önemli noktalar, linklerle.` },
  { name: 'Gezi planla', icon: MapPin, ask: 'Nereye, kaç gün, bütçe ne?', goal: (x) => `Gezi planla: ${x}. Gün gün program, ulaşım ve konaklama için gerçek örnek fiyatlar ve linkler, toplam bütçe, havaya göre ne götürmeli. Belge olarak kaydet; mesajda sadece özeti ver.` },
]

function Ready() {
  const [at, setAt] = useState(-1)
  const [text, setText] = useState('')
  const r = READY[at]
  const start = () => {
    if (!text.trim()) return
    const x = text.trim()
    startWork(`${r.name}: ${x}`.slice(0, 60), r.goal(x))
    setAt(-1)
    setText('')
  }
  return (
    <section className="ready">
      <header><h3>Hazır işler</h3></header>
      <div>{READY.map((x, i) => <button key={x.name} aria-pressed={i === at} onClick={() => setAt(i === at ? -1 : i)}><x.icon size={16} strokeWidth={1.75} />{x.name}</button>)}</div>
      {r && <form key={at} onSubmit={(e) => { e.preventDefault(); start() }}><input autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder={r.ask} aria-label={r.ask} /><button className="primary" disabled={!text.trim()}>Başlat</button></form>}
    </section>
  )
}

export function Rail({ close }: { close: () => void }) {
  const works = useIris((s) => s.works)
  const asks = useIris((s) => s.asks)
  const watches = useIris((s) => s.watches)
  const jobs = useIris((s) => s.jobs)
  const on = useIris((s) => s.settings.proactive)
  const nick = useIris((s) => s.settings.nick) || 'Iris'
  const talking = useIris((s) => s.talking)
  const current = useIris((s) => s.current)
  const thinks = useIris((s) => !!s.running[MAIN])
  const [more, setMore] = useState(false)
  const at = works.filter(busy)
  const past = works.filter((w) => !busy(w))
  const waiting = Object.keys(asks)
  const mode = !on ? 'start' : waiting.length ? 'hear' : thinks || at.length ? 'think' : 'listen'
  // The voice has the orb for itself while it lasts.
  useEffect(() => { if (!talking) Object.assign(drive, { mode, level: 0, low: 0, high: 0 }) }, [mode, talking])
  const asking = waiting.filter((id) => id !== current)
  const status = waiting.length ? 'Sana bir sorum var' : !on ? 'Duraklattın' : at.length > 1 ? `${at.length} işle uğraşıyorum` : at.length ? 'Bir işle uğraşıyorum' : watches.some((w) => !w.paused) ? 'Göz kulak oluyorum' : 'Buradayım'
  const next = [...jobs].sort((a, b) => a.at.localeCompare(b.at)).slice(0, 4)
  return (
    <aside className="rail" aria-label="Etkinlik">
      <div className={on ? 'rail-top' : 'rail-top off'}>
        {!talking && <Suspense><Orb mini /></Suspense>}
        <div className="rail-name"><span>{nick}</span><button className="icon" aria-label="Etkinliği kapat" title="Kapat" onClick={close}><X size={17} /></button></div>
        <h2 role="status" key={status}>{status}</h2>
        <button onClick={on ? pause : goOn}>{on ? <><Pause size={14} fill="currentColor" /> Duraklat</> : <><Play size={14} fill="currentColor" /> Devam et</>}</button>
      </div>
      <div className="rail-list">
        {asking.length > 0 && <Section title="Seni bekliyor">{asking.map((id) => <li key={id}><Approval ask={asks[id]} about={works.find((w) => w.id === id)?.title} /></li>)}</Section>}
        {at.length > 0 && <Section title="Yapıyorum">{at.map((w) => <Running key={w.id} w={w} />)}</Section>}
        {watches.length > 0 && <Section title="Takip ettiklerim">{watches.map((w) => <Watching key={w.id} w={w} />)}</Section>}
        {next.length > 0 && <Section title="Sırada" all={jobs.length > 4 && <button className="quiet" onClick={() => cut(() => patch({ view: 'plan' }))}>Hepsi</button>}>{next.map((j) => <Later key={j.id} j={j} />)}</Section>}
        {past.length > 0 && (
          <Section title="Bitenler" all={past.length > 4 && <button className="quiet" onClick={() => setMore(!more)}>{more ? 'Az göster' : 'Hepsi'}</button>}>
            {past.slice(0, more ? 40 : 4).map((w) => (
              <li key={w.id} className={`item past ${w.state}`}><button className="main" onClick={() => open(w.id)}><strong>{w.title}</strong><span>{STATE[w.state]}, {when(w.ended ?? w.at).toLocaleLowerCase('tr')}</span></button><button className="icon" aria-label={`Sil: ${w.title}`} title="Sil" onClick={() => deleteWork(w.id)}><Trash2 size={15} /></button></li>
            ))}
          </Section>
        )}
        <Ready />
      </div>
    </aside>
  )
}
