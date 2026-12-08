// The owner's panel. It only shows and asks; whether someone may, the database decides on every call.
import { Activity, Ban, Bell, Bug, Check, Copy, DoorClosed, Heart, Inbox, KeyRound, ScrollText, Search, SlidersHorizontal, Trash2, Users, X } from 'lucide-react'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { PROVIDERS, type ProviderId } from './ai'
import { Aperture } from './Aperture'
import { hello, inWords, rpc, signOut, useCloud } from './cloud'
import { Door, SignedInAs, SignIn } from './Gate'
import { Title } from './Chat'
import './suite.css'
import './dot.css'
import './gate.css'
import './admin.css'

type State = 'waiting' | 'in' | 'blocked'
type Config = { mode: 'locked' | 'open' | 'closed'; message: string; web: boolean; app: boolean; shared: boolean; daily: number; daily_all: number; min_version: string }
type Home = { config: Config; people: number; in: number; waiting: number; blocked: number; now: number; today: number; week: number; inbox: number; errors: number; bytes: number; items: number; aiToday: number; devices: Record<string, number>; versions: { version: string; n: number }[]; series: { day: string; active: number; ai: number; joined: number }[]; top: { id: string; email: string; n: number }[] }
type Row = { id: string; email: string; state: State; wish: string; note: string; joined: string; seen: string; daily: number | null; code: string | null; admin: boolean; used: number; kinds: string[] }
type Person = Row & { confirmed: boolean; created: string; let_in: string | null; devices: { id: string; kind: string; label: string; version: string; seen: string }[]; usage: { day: string; kind: string; n: number }[]; inbox: Item[]; bytes: number; items: number }
type Item = { id: number; email: string; kind: string; body: string; version: string; state: 'new' | 'done'; answer: string; times: number; at: string }
type Code = { code: string; note: string; left_over: number; used: number; ends: string | null; made: string }
type News = { id: string; title: string; body: string; active: boolean; ends: string | null; at: string }
type Log = { id: number; at: string; email: string; what: string; detail: Record<string, any> }

const admin = <T,>(what: string, p: Record<string, unknown> = {}) => rpc<T>('iris_admin', { p_what: what, p })
const num = (n: number) => Number(n).toLocaleString('tr-TR')
const size = (b: number) => (b > 1e6 ? `${num(Math.round(b / 1e5) / 10)} MB` : `${num(Math.round(b / 1e3))} KB`)
const date = (s: string) => new Date(s).toLocaleString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const ago = (s: string) => { const m = Math.round((Date.now() - +new Date(s)) / 60_000); return m < 15 ? 'şu an' : m < 60 ? `${m} dk önce` : m < 1440 ? `${Math.round(m / 60)} saat önce` : `${Math.round(m / 1440)} gün önce` }
const STATE: Record<State, string> = { waiting: 'Bekliyor', in: 'İçeride', blocked: 'Engelli' }
const KIND: Record<string, string> = { app: 'Uygulama', web: 'Web', phone: 'Telefon' }
const USE: Record<string, string> = { ai: 'Ortak anahtarla cevap', own: 'Web cevabı', search: 'Arama', read: 'Sayfa okuma', image: 'Resim' }

let shout: (t: string) => void = () => {}
/** Does something and says if it did not work. */
const act = async (work: () => Promise<unknown>, done = '') => { try { await work(); if (done) shout(done); return true } catch (e) { shout(inWords(e)); return false } }

function useData<T>(what: string, p: Record<string, unknown> = {}): [T | null, () => void] {
  const [data, setData] = useState<T | null>(null)
  const key = JSON.stringify(p)
  const [n, again] = useState(0)
  useEffect(() => {
    let on = true
    admin<T>(what, JSON.parse(key)).then((d) => on && setData(d), (e) => on && shout(inWords(e)))
    return () => { on = false }
  }, [what, key, n])
  return [data, useCallback(() => again((x) => x + 1), [])]
}

/** A dangerous button asks once more, in place. */
function Sure({ children, sure, go }: { children: ReactNode; sure: string; go: () => void }) {
  const [ask, setAsk] = useState(false)
  return ask ? <button className="danger" autoFocus onBlur={() => setAsk(false)} onClick={() => { setAsk(false); go() }}>{sure}</button> : <button className="quiet" onClick={() => setAsk(true)}>{children}</button>
}

function Bars({ title, data, unit }: { title: string; data: { day: string; n: number }[]; unit: string }) {
  const [at, setAt] = useState<number | null>(null)
  const top = Math.max(1, ...data.map((d) => d.n))
  const shown = at === null ? null : data[at]
  const word = (d: string) => new Date(`${d}T12:00`).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' })
  return (
    <figure className="bars">
      <figcaption><span>{title}</span><b>{shown ? `${word(shown.day)}: ${num(shown.n)} ${unit}` : `toplam ${num(data.reduce((a, d) => a + d.n, 0))}`}</b></figcaption>
      <div role="img" aria-label={`${title}, son ${data.length} gün, en çok ${top}`} onPointerLeave={() => setAt(null)}>
        {data.map((d, i) => <i key={d.day} data-on={at === i || undefined} onPointerEnter={() => setAt(i)}><em style={{ height: `${d.n ? Math.max((d.n / top) * 100, 3) : 0}%` }} /></i>)}
      </div>
      <small><span>{word(data[0].day)}</span><span>bugün</span></small>
    </figure>
  )
}

const MODES: [Config['mode'], string, string][] = [['locked', 'Kilitli', 'Sadece senin açtıkların girer'], ['open', 'Herkese açık', 'Hesap açan herkes girer'], ['closed', 'Tamamen kapalı', 'Senden başka kimse giremez']]

function HomePage({ go }: { go: (p: Page, f?: string) => void }) {
  const [days, setDays] = useState(30)
  const [h, again] = useData<Home>('home', { days })
  useEffect(() => { const t = setInterval(again, 60_000); return () => clearInterval(t) }, [])
  if (!h) return <Wait />
  return (
    <>
      <header><h1>Genel bakış</h1><div className="seg">{[7, 30, 90].map((d) => <button key={d} aria-checked={days === d} role="radio" onClick={() => setDays(d)}>{d} gün</button>)}</div></header>
      <section className="lock" data-mode={h.config.mode}>
        <div><strong>{MODES.find((m) => m[0] === h.config.mode)![1]}</strong><span>{MODES.find((m) => m[0] === h.config.mode)![2]}</span></div>
        {h.waiting > 0 && <button className="primary" onClick={() => go('people', 'waiting')}>{num(h.waiting)} kişi kapıda bekliyor</button>}
      </section>
      <dl className="stats">
        <div><dt>Şu an açık</dt><dd>{num(h.now)}</dd><small>son 15 dakika</small></div>
        <div><dt>Bugün kullanan</dt><dd>{num(h.today)}</dd><small>bu hafta {num(h.week)}</small></div>
        <div><dt>İçerideki</dt><dd>{num(h.in)}</dd><small>toplam {num(h.people)} hesap{h.blocked ? `, ${num(h.blocked)} engelli` : ''}</small></div>
        <div><dt>Bugün ortak anahtar</dt><dd>{num(h.aiToday)}</dd><small>sınır {num(h.config.daily_all)}</small></div>
      </dl>
      <Bars title="Günlük kullanan kişi" unit="kişi" data={h.series.map((s) => ({ day: s.day, n: s.active }))} />
      <div className="two">
        <Bars title="Sunucudan geçen cevaplar" unit="cevap" data={h.series.map((s) => ({ day: s.day, n: Number(s.ai) }))} />
        <Bars title="Yeni hesaplar" unit="hesap" data={h.series.map((s) => ({ day: s.day, n: s.joined }))} />
      </div>
      <div className="two">
        <section><h2>En çok kullananlar</h2>{h.top.length ? <ul className="list">{h.top.map((t) => <li key={t.id}><button onClick={() => go('people', `#${t.id}`)}>{t.email}</button><b>{num(t.n)}</b></li>)}</ul> : <p className="none">Henüz yok.</p>}</section>
        <section><h2>Nereden</h2><ul className="list">
          {Object.entries(h.devices).map(([k, n]) => <li key={k}><span>{KIND[k] ?? k}</span><b>{num(n)} kişi</b></li>)}
          {h.versions.map((v) => <li key={v.version}><span>Uygulama sürümü {v.version || '?'}</span><b>{num(v.n)}</b></li>)}
          <li><span>Buluttaki veri</span><b>{size(h.bytes)}</b></li>
          <li><button onClick={() => go('inbox')}>Okunmamış mesaj</button><b>{num(h.inbox)}</b></li>
          <li><button onClick={() => go('errors')}>Yeni hata</button><b>{num(h.errors)}</b></li>
        </ul></section>
      </div>
    </>
  )
}

function Detail({ id, close, changed }: { id: string; close: () => void; changed: () => void }) {
  const [p, again] = useData<Person>('person', { id })
  const [note, setNote] = useState<string>()
  const [daily, setDaily] = useState<string>()
  useEffect(() => { const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }; addEventListener('keydown', esc); return () => removeEventListener('keydown', esc) }, [])
  const set = (x: Record<string, unknown>, done: string) => void act(() => admin('set', { ids: [id], ...x }), done).then(() => { again(); changed() })
  const sum = (k: string) => p?.usage.filter((u) => u.kind === k).reduce((a, u) => a + u.n, 0) ?? 0
  return (
    <aside className="detail" aria-label="Kişi">
      <button className="icon shut" aria-label="Kapat" onClick={close}><X size={18} /></button>
      {!p ? <Wait /> : (
        <>
          <h2>{p.email}</h2>
          <p><Tag s={p.state} admin={p.admin} /> {p.confirmed ? '' : 'E-postası onaysız. '}Hesap {date(p.created)}, son görülme {ago(p.seen)}</p>
          <div className="row">
            {p.state !== 'in' && <button className="primary" onClick={() => set({ state: 'in' }, 'İçeri alındı.')}>İçeri al</button>}
            {p.state === 'in' && !p.admin && <button onClick={() => set({ state: 'waiting' }, 'Kapıya alındı.')}>Kapıya al</button>}
            {p.state !== 'blocked' && !p.admin && <Sure sure="Engelle, emin misin?" go={() => set({ state: 'blocked' }, 'Engellendi.')}>Engelle</Sure>}
          </div>
          {p.wish && <blockquote>{p.wish}</blockquote>}
          <form className="form" onSubmit={(e) => { e.preventDefault(); set({ ...(note !== undefined ? { note } : {}), ...(daily !== undefined ? { daily: daily === '' ? null : Number(daily) } : {}) }, 'Kaydedildi.') }}>
            <label>Senin notun<textarea rows={2} maxLength={2000} value={note ?? p.note} onChange={(e) => setNote(e.target.value)} placeholder="Sadece sen görürsün" /></label>
            <label>Günlük ücretsiz hak<input type="number" min={0} max={100000} value={daily ?? p.daily ?? ''} onChange={(e) => setDaily(e.target.value)} placeholder="Boşsa genel sınır geçerli" /></label>
            <button disabled={note === undefined && daily === undefined}>Kaydet</button>
          </form>
          <h3>Son 30 gün</h3>
          <ul className="list">{Object.entries(USE).filter(([k]) => sum(k)).map(([k, t]) => <li key={k}><span>{t}</span><b>{num(sum(k))}</b></li>)}<li><span>Açtığı gün sayısı</span><b>{new Set(p.usage.filter((u) => u.kind.startsWith('seen-')).map((u) => u.day)).size}</b></li>{p.code && <li><span>Giriş kodu</span><b>{p.code}</b></li>}</ul>
          <h3>Cihazları</h3>
          <ul className="list">{p.devices.map((d) => <li key={d.id}><span>{KIND[d.kind]}{d.label && d.kind !== 'app' ? `, ${d.label}` : ''}{d.version ? ` ${d.version}` : ''}</span><small>{ago(d.seen)}</small></li>)}</ul>
          {p.inbox.length > 0 && <><h3>Yazdıkları</h3><ul className="list">{p.inbox.map((i) => <li key={i.id}><span>{i.body.slice(0, 140)}</span><small>{date(i.at)}</small></li>)}</ul></>}
          <h3>Verisi</h3>
          <p>{num(p.items)} parça, {size(p.bytes)}. İçi bu panelde görünmez.</p>
          {p.items > 0 && <Sure sure="Buluttaki her şeyini sil, geri gelmez" go={() => void act(() => admin('wipe', { id }), 'Silindi.').then(again)}>Buluttaki verisini sil</Sure>}
        </>
      )}
    </aside>
  )
}

const Tag = ({ s, admin: a }: { s: State; admin?: boolean }) => <span className="tag" data-s={a ? 'in' : s}>{a ? 'Yönetici' : STATE[s]}</span>

function PeoplePage({ first }: { first?: string }) {
  const [q, setQ] = useState('')
  const [find, setFind] = useState('')
  const [state, setState] = useState(first && !first.startsWith('#') ? first : '')
  const [sort, setSort] = useState('seen')
  const [from, setFrom] = useState(0)
  const [picked, setPicked] = useState<string[]>([])
  const [open, setOpen] = useState(first?.startsWith('#') ? first.slice(1) : '')
  useEffect(() => { const t = setTimeout(() => { setFind(q); setFrom(0) }, 300); return () => clearTimeout(t) }, [q])
  const [d, again] = useData<{ total: number; rows: Row[] }>('people', { q: find, state, sort, from })
  useEffect(() => setPicked([]), [find, state, from])
  const many = (s: State, done: string) => void act(() => admin('set', { ids: picked, state: s }), done).then(() => { setPicked([]); again() })
  const one = (id: string, s: State, done: string) => void act(() => admin('set', { ids: [id], state: s }), done).then(again)
  return (
    <>
      <header><h1>Kişiler</h1><label className="search"><Search size={16} /><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="E-posta ya da not ara" aria-label="Ara" /></label></header>
      <div className="row tools-row">
        <div className="seg">{[['', 'Hepsi'], ['waiting', 'Bekleyen'], ['in', 'İçeride'], ['blocked', 'Engelli']].map(([s, t]) => <button key={s} role="radio" aria-checked={state === s} onClick={() => { setState(s); setFrom(0) }}>{t}</button>)}</div>
        <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sırala"><option value="seen">Son görülen</option><option value="joined">En yeni</option><option value="email">E-posta</option></select>
        {picked.length > 0 && <><span className="grow" /><b>{picked.length} seçili</b><button className="primary" onClick={() => many('in', 'İçeri alındılar.')}>Hepsini al</button><Sure sure="Hepsini engelle" go={() => many('blocked', 'Engellendiler.')}>Engelle</Sure></>}
      </div>
      {!d ? <Wait /> : !d.rows.length ? <p className="none">{find || state ? 'Buna uyan kimse yok.' : 'Henüz kimse hesap açmadı.'}</p> : (
        <div className="table"><table>
          <thead><tr><th><input type="checkbox" aria-label="Hepsini seç" checked={picked.length === d.rows.length} onChange={(e) => setPicked(e.target.checked ? d.rows.map((r) => r.id) : [])} /></th><th>Kişi</th><th>Durum</th><th>Nerede</th><th>30 günde</th><th>Son görülme</th><th /></tr></thead>
          <tbody>{d.rows.map((r) => (
            <tr key={r.id} aria-selected={open === r.id}>
              <td><input type="checkbox" aria-label={`Seç: ${r.email}`} checked={picked.includes(r.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, r.id] : picked.filter((x) => x !== r.id))} /></td>
              <td><button className="who" onClick={() => setOpen(r.id)}>{r.email}</button>{(r.note || r.wish) && <small>{r.note || r.wish}</small>}</td>
              <td><Tag s={r.state} admin={r.admin} /></td>
              <td>{r.kinds.map((k) => KIND[k]).join(', ') || 'yok'}</td>
              <td>{num(r.used)}</td>
              <td>{ago(r.seen)}</td>
              <td className="acts">{r.state !== 'in' && !r.admin && <button className="icon" title="İçeri al" aria-label={`İçeri al: ${r.email}`} onClick={() => one(r.id, 'in', `${r.email} içeride.`)}><Check size={18} /></button>}{r.state === 'in' && !r.admin && <button className="icon" title="Kapıya al" aria-label={`Kapıya al: ${r.email}`} onClick={() => one(r.id, 'waiting', `${r.email} kapıya alındı.`)}><DoorClosed size={18} /></button>}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {d && d.total > 50 && <div className="row"><button disabled={!from} onClick={() => setFrom(Math.max(0, from - 50))}>Önceki</button><span>{num(from + 1)}-{num(Math.min(from + 50, d.total))} / {num(d.total)}</span><button disabled={from + 50 >= d.total} onClick={() => setFrom(from + 50)}>Sonraki</button></div>}
      {open && <Detail key={open} id={open} close={() => setOpen('')} changed={again} />}
    </>
  )
}

function CodesPage() {
  const [codes, again] = useData<Code[]>('codes')
  const copy = (t: string) => void navigator.clipboard.writeText(t).then(() => shout('Kopyalandı.'), () => {})
  const live = (c: Code) => c.left_over > 0 && (!c.ends || new Date(c.ends) > new Date())
  return (
    <>
      <header><h1>Davet kodları</h1></header>
      <p className="lead">Kodu giren kişi senin onayını beklemeden içeri girer.</p>
      <form className="inline" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void act(async () => { const r = await admin<{ codes: string[] }>('code', { note: f.get('note'), uses: Number(f.get('uses')), days: Number(f.get('days')), count: Number(f.get('count')) }); copy(r.codes.join('\n')) }, 'Kod hazır ve kopyalandı.').then(again) }}>
        <label>Kimin için<input name="note" maxLength={200} placeholder="Sınıftakiler" /></label>
        <label>Kaç kişi<input name="uses" type="number" min={1} max={1000} defaultValue={1} /></label>
        <label>Kaç gün geçerli<input name="days" type="number" min={0} max={365} defaultValue={7} title="0: süresiz" /></label>
        <label>Kaç kod<input name="count" type="number" min={1} max={50} defaultValue={1} /></label>
        <button className="primary">Kod yap</button>
      </form>
      {!codes ? <Wait /> : !codes.length ? <p className="none">Henüz kod yok.</p> : <div className="table"><table><thead><tr><th>Kod</th><th>Kimin için</th><th>Kalan</th><th>Giren</th><th>Bitiş</th><th /></tr></thead><tbody>{codes.map((c) => (
        <tr key={c.code} className={live(c) ? '' : 'old'}><td><button className="who code" onClick={() => copy(c.code)}>{c.code} <Copy size={14} /></button></td><td>{c.note}</td><td>{c.left_over}</td><td>{c.used}</td><td>{c.ends ? date(c.ends) : 'süresiz'}</td><td className="acts"><button className="icon" aria-label={`Sil: ${c.code}`} title="Sil" onClick={() => void act(() => admin('uncode', { code: c.code }), 'Kod silindi. Girmiş olanlar içeride kalır.').then(again)}><Trash2 size={16} /></button></td></tr>
      ))}</tbody></table></div>}
    </>
  )
}

function NewsPage() {
  const [news, again] = useData<News[]>('news')
  const blank = { id: undefined as string | undefined, title: '', body: '', days: '7' }
  const [n, setN] = useState(blank)
  return (
    <>
      <header><h1>Duyurular</h1></header>
      <p className="lead">İçerideki herkesin Iris'inde en üstte görünür. Kapatan bir daha görmez.</p>
      <form className="form" onSubmit={(e) => { e.preventDefault(); void act(() => admin('tell', { id: n.id, title: n.title.trim(), body: n.body.trim(), ends: Number(n.days) > 0 ? new Date(Date.now() + Number(n.days) * 86_400_000).toISOString() : null }), 'Yayında.').then((ok) => { if (ok) setN(blank); again() }) }}>
        <label>Başlık<input required maxLength={120} value={n.title} onChange={(e) => setN({ ...n, title: e.target.value })} /></label>
        <label>Yazı<textarea rows={3} maxLength={2000} value={n.body} onChange={(e) => setN({ ...n, body: e.target.value })} /></label>
        <label>Kaç gün dursun<input type="number" min={0} max={365} value={n.days} onChange={(e) => setN({ ...n, days: e.target.value })} /></label>
        <div className="row"><button className="primary" disabled={!n.title.trim()}>{n.id ? 'Değiştir' : 'Yayınla'}</button>{n.id && <button type="button" className="quiet" onClick={() => setN(blank)}>Vazgeç</button>}</div>
      </form>
      {!news ? <Wait /> : <ul className="cards">{news.map((x) => (
        <li key={x.id}><div><strong>{x.title}</strong><p>{x.body}</p><small>{date(x.at)}{!x.active || (x.ends && new Date(x.ends) < new Date()) ? ', bitti' : x.ends ? `, ${date(x.ends)} tarihine kadar` : ''}</small></div><div className="row"><button onClick={() => setN({ id: x.id, title: x.title, body: x.body, days: '7' })}>Düzenle</button><button onClick={() => void act(() => admin('tell', { ...x, active: !x.active })).then(again)}>{x.active ? 'Durdur' : 'Yine yayınla'}</button><Sure sure="Sil?" go={() => void act(() => admin('untell', { id: x.id })).then(again)}>Sil</Sure></div></li>
      ))}</ul>}
    </>
  )
}

function InboxPage({ errors }: { errors: boolean }) {
  const [state, setState] = useState('new')
  const [items, again] = useData<Item[]>('inbox', { errors, state })
  const [texts, setTexts] = useState<Record<number, string>>({})
  const done = (id: number, x: Record<string, unknown>, t: string) => void act(() => admin('answer', { id, ...x }), t).then(again)
  return (
    <>
      <header><h1>{errors ? 'Hatalar' : 'Gelen kutusu'}</h1><div className="seg">{[['new', 'Yeni'], ['', 'Hepsi']].map(([s, t]) => <button key={s} role="radio" aria-checked={state === s} onClick={() => setState(s)}>{t}</button>)}</div></header>
      {errors && <div className="row"><p className="lead grow">Iris'te bir şey bozulunca kendiliğinden gelir. İçinde kişilerin yazdıkları yoktur.</p>{!!items?.length && state === 'new' && <button onClick={() => void act(() => admin('errors-done'), 'Hepsi kapandı.').then(again)}>Hepsini kapat</button>}</div>}
      {!items ? <Wait /> : !items.length ? <p className="none">{errors ? 'Hata yok.' : 'Yeni mesaj yok.'}</p> : <ul className="cards">{items.map((i) => (
        <li key={i.id}>
          <div><small>{{ bug: 'Hata bildirimi', idea: 'Fikir', love: 'Beğeni', error: `Hata${i.times > 1 ? `, ${i.times} kez` : ''}` }[i.kind]} · {i.email} · {i.version} · {date(i.at)}</small>{errors ? <pre>{i.body}</pre> : <p>{i.body}</p>}{i.answer && <blockquote>{i.answer}</blockquote>}</div>
          <div className="row">
            {!errors && <input value={texts[i.id] ?? ''} maxLength={2000} onChange={(e) => setTexts({ ...texts, [i.id]: e.target.value })} placeholder="Cevabın onun Iris'inde görünür" aria-label="Cevap" />}
            {!errors && <button className="primary" disabled={!texts[i.id]?.trim()} onClick={() => { done(i.id, { answer: texts[i.id].trim(), state: 'done' }, 'Cevap gönderildi.'); setTexts({ ...texts, [i.id]: '' }) }}>Gönder</button>}
            <button onClick={() => done(i.id, { state: i.state === 'new' ? 'done' : 'new' }, '')}>{i.state === 'new' ? 'Kapat' : 'Yeniden aç'}</button>
          </div>
        </li>
      ))}</ul>}
    </>
  )
}

function ConfigPage() {
  const [h, again] = useData<Home>('home', { days: 7 })
  const [c, setC] = useState<Partial<Config>>({})
  if (!h) return <Wait />
  const now = { ...h.config, ...c }
  const set = (x: Partial<Config>) => setC({ ...c, ...x })
  const toggle = (k: 'web' | 'app' | 'shared', t: string, note: string) => <label className="switch"><input type="checkbox" checked={now[k]} onChange={(e) => set({ [k]: e.target.checked })} /><span>{t}<small>{note}</small></span></label>
  return (
    <>
      <header><h1>Ayarlar</h1></header>
      <form className="form" onSubmit={(e) => { e.preventDefault(); void act(() => admin('config', c), 'Kaydedildi.').then((ok) => { if (ok) { again(); setC({}) } }) }}>
        <div className="choices" role="radiogroup" aria-label="Kapı">{MODES.map(([m, t, note]) => <button type="button" key={m} role="radio" aria-checked={now.mode === m} onClick={() => set({ mode: m })}><strong>{t}</strong><small>{note}</small></button>)}</div>
        <label>Kapıdakilere yazı<textarea rows={2} maxLength={500} value={now.message} onChange={(e) => set({ message: e.target.value })} placeholder="Boşsa hazır yazı görünür" /></label>
        {toggle('app', 'Windows uygulaması açık', 'Kapatırsan sadece web çalışır.')}
        {toggle('web', 'Web ve telefon açık', 'Kapatırsan sadece uygulama çalışır.')}
        <h2>Yapay zekâ</h2>
        {toggle('shared', 'Ortak anahtarı kullandır', 'Kendi anahtarı olmayanlar senin Supabase’e koyduğun NVIDIA anahtarını kullanır.')}
        <label>Kişi başı günlük sınır<input type="number" min={0} max={100000} value={now.daily} onChange={(e) => set({ daily: Number(e.target.value) })} /></label>
        <label>Herkes için günlük toplam sınır<input type="number" min={0} value={now.daily_all} onChange={(e) => set({ daily_all: Number(e.target.value) })} /></label>
        <h2>Sürüm</h2>
        <label>En eski çalışan sürüm<input value={now.min_version} pattern="(\d+\.\d+\.\d+)?" placeholder="Boşsa hepsi çalışır" onChange={(e) => set({ min_version: e.target.value.trim() })} /><small>Daha eskiler açılınca güncelleme ister.</small></label>
        <button className="primary" disabled={!Object.keys(c).length}>Kaydet</button>
      </form>
    </>
  )
}

const DID: Record<string, (d: Record<string, any>) => string> = {
  set: (d) => `${(d.people ?? []).join(', ')}: ${d.state ? STATE[d.state as State] : 'not ya da sınır değişti'}`, wipe: (d) => `${d.person} verisi silindi`, code: (d) => `${d.codes?.length ?? 0} davet kodu yapıldı`, uncode: (d) => `${d.code} kodu silindi`, 'family-key': (d) => `Aile anahtarı kondu: ${d.model}`, 'family-unkey': () => 'Aile anahtarı silindi', 'family-member': (d) => `${d.person} ${d.on ? 'aileye eklendi' : 'aileden çıkarıldı'}`, config: (d) => `Ayar: ${Object.entries(d).map(([k, v]) => `${k} = ${v}`).join(', ')}`, tell: (d) => `Duyuru: ${d.title}`, untell: () => 'Duyuru silindi', answer: (d) => (d.answer ? 'Mesaja cevap verildi' : 'Mesaj kapatıldı ya da açıldı'), 'errors-done': () => 'Hatalar kapatıldı',
}
type Family = { key: { provider: string; model: string; end: string; made: string } | null; people: { id: string; email: string; family: boolean }[] }
const kin = <T,>(what: string, p: Record<string, unknown> = {}) => rpc<T>('iris_family_admin', { p_what: what, p })
function FamilyPage() {
  const [f, setF] = useState<Family | null>(null)
  const [edit, setEdit] = useState(false)
  const [provider, setProvider] = useState<ProviderId>('nvidia')
  const [model, setModel] = useState<string>(PROVIDERS[0].models[0])
  const [key, setKey] = useState('')
  const again = useCallback(() => void kin<Family>('get').then(setF, (e) => shout(inWords(e))), [])
  useEffect(again, [again])
  if (!f) return <Wait />
  const models = PROVIDERS.find((p) => p.id === provider)!.models
  const save = () => void act(() => kin('key', { provider, model: model.trim(), key: key.trim() }), 'Kaydedildi.').then((ok) => { if (ok) { setKey(''); setEdit(false); again() } })
  return (
    <>
      <header><h1>Aile</h1></header>
      <p className="lead">Buraya bir anahtar koyarsın, seçtiğin kişiler hiçbir şey ayarlamadan Iris'i kullanır. Anahtarı kimse göremez, sen de bir daha göremezsin. Kullandıkları senin hesabından gider.</p>
      {f.key && !edit ? (
        <div className="row"><span><b>{PROVIDERS.find((p) => p.id === f.key!.provider)?.name ?? f.key.provider}</b>, {f.key.model}, sonu …{f.key.end}</span>
          <button onClick={() => { setProvider(f.key!.provider as ProviderId); setModel(f.key!.model); setEdit(true) }}>Değiştir</button>
          <Sure sure="Sil, emin misin?" go={() => void act(() => kin('unkey'), 'Silindi.').then(again)}>Anahtarı sil</Sure></div>
      ) : (
        <form className="form" autoComplete="off" onSubmit={(e) => { e.preventDefault(); save() }}>
          <label>Hangi yapay zekâ<select value={provider} onChange={(e) => { const id = e.target.value as ProviderId; setProvider(id); setModel(PROVIDERS.find((p) => p.id === id)!.models[0]) }}>{PROVIDERS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label>Model<input list="family-models" required value={model} onChange={(e) => setModel(e.target.value)} /></label>
          <datalist id="family-models">{models.map((m) => <option key={m} value={m} />)}</datalist>
          <label>Anahtar<input type="password" autoComplete="off" value={key} required={f.key?.provider !== provider} minLength={10} onChange={(e) => setKey(e.target.value)} placeholder={f.key?.provider === provider ? 'Boş bırakırsan eskisi kalır' : 'Yapıştır'} /></label>
          <div className="row"><button className="primary">Kaydet</button>{f.key && <button type="button" onClick={() => setEdit(false)}>Vazgeç</button>}</div>
        </form>
      )}
      <h2>Kimler kullansın?</h2>
      {f.people.length ? f.people.map((p) => <label className="switch" key={p.id}><input type="checkbox" checked={p.family} onChange={(e) => { const on = e.target.checked; void act(() => kin('member', { id: p.id, on }), on ? 'Aileye eklendi.' : 'Aileden çıkarıldı.').then(again) }} /><span>{p.email}</span></label>) : <p className="none">Önce Kişiler sayfasından birini içeri al.</p>}
    </>
  )
}

function LogPage() {
  const [log] = useData<Log[]>('log')
  return <><header><h1>Kayıt</h1></header><p className="lead">Bu panelde yapılan her değişiklik.</p>{!log ? <Wait /> : !log.length ? <p className="none">Henüz yok.</p> : <ul className="list">{log.map((l) => <li key={l.id}><span>{DID[l.what]?.(l.detail) ?? l.what}</span><small>{l.email}, {date(l.at)}</small></li>)}</ul>}</>
}

const Wait = () => <div className="admin-wait"><Aperture size={40} busy /></div>

type Page = 'home' | 'people' | 'family' | 'codes' | 'news' | 'inbox' | 'errors' | 'config' | 'log'
const PAGES: [Page, string, typeof Users][] = [['home', 'Genel bakış', Activity], ['people', 'Kişiler', Users], ['family', 'Aile', Heart], ['codes', 'Davet kodları', KeyRound], ['news', 'Duyurular', Bell], ['inbox', 'Gelen kutusu', Inbox], ['errors', 'Hatalar', Bug], ['config', 'Ayarlar', SlidersHorizontal], ['log', 'Kayıt', ScrollText]]

export function Admin() {
  const user = useCloud((c) => c.user)
  const access = useCloud((c) => c.access)
  const [[page, filter], setPage] = useState<[Page, string?]>(['home'])
  const [said, setSaid] = useState('')
  const [bad, setBad] = useState('')
  useEffect(() => { document.title = 'Iris yönetim'; shout = (t) => setSaid(t) }, [])
  useEffect(() => { if (!said) return; const t = setTimeout(() => setSaid(''), 4000); return () => clearTimeout(t) }, [said])
  useEffect(() => { if (user) hello(false).catch((e) => setBad(inWords(e))) }, [user?.id])
  if (!user) return <SignIn />
  if (bad && !access) return <Door><Title text="Ulaşamadım." /><p className="lead">{bad}</p><SignedInAs /></Door>
  if (!access) return <Wait />
  if (!access.admin) return <Door open={0.05}><div className="row"><Ban size={28} /></div><Title text="Burası yöneticiye ait." /><SignedInAs /></Door>
  const go = (p: Page, f?: string) => setPage([p, f])
  return (
    <div className="admin">
      <nav aria-label="Yönetim"><a className="brand" href="/app/"><Aperture size={26} />Iris</a>{PAGES.map(([p, t, Icon]) => <button key={p} aria-current={page === p} onClick={() => go(p)}><Icon size={18} strokeWidth={1.75} /><span>{t}</span></button>)}<span className="grow" /><small>{user.email}</small><button onClick={signOut}><span>Çıkış yap</span></button></nav>
      <main key={page + (filter ?? '')}>{page === 'home' ? <HomePage go={go} /> : page === 'people' ? <PeoplePage first={filter} /> : page === 'family' ? <FamilyPage /> : page === 'codes' ? <CodesPage /> : page === 'news' ? <NewsPage /> : page === 'config' ? <ConfigPage /> : page === 'log' ? <LogPage /> : <InboxPage errors={page === 'errors'} />}</main>
      {said && <div className="toast" role="status">{said}</div>}
    </div>
  )
}
