import { ArrowUp, Camera, Copy, Hammer, Mic, Paperclip, Square, X } from 'lucide-react'
import { lazy, Suspense, useEffect, useRef, useState, type PointerEvent } from 'react'
import { send, steer, stop } from './agent'
import { imagesOf, textOf, type Call, type Msg } from './ai'
import { Aperture } from './Aperture'
import { cut } from './cut'
import { deeds, PICKABLE, readGiven } from './files'
import { Review } from './School'
import { WorkCard, WorkHead } from './Dot'
import { Meet } from './Meet'
import { tellWork } from './work'
import { host, onWeb } from './host'
import { editChat, getState, isWork, MAIN, openChat, patch, saveSettings, useIris, type State } from './store'
import { Drawing } from './visuals/Drawing'
import { GeometryFigure } from './visuals/Figure'
import { Cards, Info, Quiz, Steps } from './visuals/Info'
import { MiniApp } from './visuals/MiniApp'
import { Plot } from './visuals/Plot'
import { Ui } from './visuals/Ui'
import { plain } from './visuals/markup'
import { Simulation } from './visuals/Sim'

const Scene = lazy(() => import('./visuals/Scene'))

const DID: Record<string, (a: Record<string, string>) => string> = {
  remember: (a) => `Aklıma yazdım: ${a.text ?? ''}`,
  forget: () => 'Bir bilgiyi sildim',
  add_task: (a) => `Plana ekledim: ${a.title ?? ''}`,
  keep_question: () => 'Bu soruyu tekrar soracağım',
  plan_exam: (a) => `Sınavı planladım: ${a.title ?? ''}`,
  focus: (a) => (Number(a.minutes) > 0 ? `Süre başladı: ${a.minutes} dakika` : 'Süreyi bitirdim'),
  add_goal: (a) => `Ekledim: ${a.title ?? ''}`,
  mark_goal: () => 'İşaretledim',
  review: () => 'Kartlarına baktım',
  finish_task: () => 'Görevi tamamladım',
  look_at_screen: () => 'Ekrana baktım',
  draw_on_screen: () => 'Ekrana çizdim',
  web_search: (a) => `Aradım: ${a.query ?? ''}`,
  read_page: (a) => `Okudum: ${a.url ?? ''}`,
  list_files: () => 'Klasöre baktım',
  read_file: (a) => `Okudum: ${a.path ?? ''}`,
  edit_file: (a) => `Değiştirdim: ${a.path ?? ''}`,
  write_file: (a) => `Yazdım: ${a.path ?? ''}`,
  weather: (a) => `Havaya baktım: ${a.place ?? ''}`,
  currency: () => 'Kura baktım',
  calculate: (a) => `Hesapladım: ${a.expression ?? ''}`,
  open: (a) => `Açtım: ${a.what ?? ''}`,
  find_files: (a) => `Dosyalarında aradım: ${a.words ?? ''}`,
  media: () => 'Müzik ve ses',
  copy: () => 'Panoya kopyaladım',
  check_in: (a) => `Sana yazacağım: ${a.at ? new Date(a.at).toLocaleString('tr-TR', { weekday: 'long', hour: '2-digit', minute: '2-digit' }) : ''}`,
  cancel_check_in: () => 'Kendi hatırlatmamı sildim',
  list_events: () => 'Takvime baktım',
  add_event: (a) => `Takvime koydum: ${a.title ?? ''}`,
  change_event: (a) => `Etkinliği değiştirdim: ${a.title ?? ''}`,
  delete_event: () => 'Etkinliği sildim',
  search_mail: () => 'Postaya baktım',
  read_mail: () => 'Bir e-posta okudum',
  send_mail: (a) => `E-posta gönderdim: ${a.to ?? ''}`,
  start_work: (a) => `İşe başladım: ${a.title ?? ''}`,
  steer_work: () => 'İşe haber verdim',
  stop_work: () => 'İşi durdurdum',
  watch: (a) => `Takibe aldım: ${a.what ?? ''}`,
  stop_watch: () => 'Takibi bıraktım',
  plan: () => 'Planı güncelledim',
  make_app: () => 'Uygulama yaptım',
  program: (a) => ({ list: 'Açık programlara baktım', open: `Program açtım: ${a.text ?? ''}`, click: 'Programda tıkladım', type: 'Programa yazdım' })[a.action] ?? 'Programı okudum',
  save_document: (a) => `Kaydettim: ${a.name ?? ''}`,
  browser: (a) => ({ open: `Sayfayı açtım: ${a.url ?? ''}`, click: 'Tıkladım', type: `Yazdım: ${a.text ?? ''}`, select: 'Seçtim', send: `Mesaj: ${a.text ?? ''}`, look: 'Sayfaya baktım', hand_over: 'Senden yardım istedim' })[a.action] ?? 'Sayfayı okudum',
  run_command: (a) => `Çalıştırdım: ${a.command ?? ''}`,
}
const VISUALS = ['draw', 'geometry', 'worked_steps', 'show_info', 'quiz', 'flashcards', 'plot', 'show_3d', 'simulate', 'make_image']

function Made({ id, alt }: { id: string; alt: string }) {
  const [src, setSrc] = useState<string | null>()
  useEffect(() => { void host.load(id).then(setSrc, () => setSrc(null)) }, [id])
  if (src === null) return <p className="did">Resim artık yok.</p>
  return <figure className="visual">{src && <img className="made" src={src} alt={alt} />}</figure>
}

function Action({ call, result }: { call: Call; result?: string }) {
  // The arguments are only complete once there is a result.
  if (result == null) return null
  return <Shown name={call.function.name} json={call.function.arguments} result={result} />
}

function Shown({ name, json, result }: { name: string; json: string; result: string }) {
  // Parsed once: a new object on every render would restart the drawings.
  const [a] = useState<any>(() => { try { return JSON.parse(json || '{}') } catch { return {} } })
  const bad = /^(Failed|The person said no|Stopped|find occurs|No folder|There is no|The person has|Only the person)/.test(result)
  if (!bad) {
    if (name === 'draw' && result.includes('<svg')) return <Drawing title={a.title} source={result.slice(result.indexOf('<svg'))} />
    if (name === 'geometry' && Array.isArray(a.steps)) return <GeometryFigure title={a.title} steps={a.steps} />
    if (name === 'worked_steps' && Array.isArray(a.steps)) return <Steps title={a.title} steps={a.steps} />
    if (name === 'show_info' && Array.isArray(a.items)) return <Info kind={a.kind} title={a.title} items={a.items} />
    if (name === 'quiz' && Array.isArray(a.questions)) return <Quiz title={a.title} subject={a.subject} questions={a.questions} />
    if (name === 'flashcards' && Array.isArray(a.cards)) return <Cards title={a.title} subject={a.subject} cards={a.cards} />
    if (name === 'review' && result.startsWith('Shown')) return <Review />
    const work = name === 'start_work' && result.match(/\[(work-\w+)\]/)
    if (work) return <WorkCard id={work[1]} />
    if (name === 'save_document' && result.startsWith('Saved: ')) return <div className="did row"><span>Kaydettim: {result.slice(7).split(/[\\/]/).at(-1)}</span><button onClick={() => void host.openFile(result.slice(7)).catch(() => {})}>Belgeyi aç</button></div>
    const app = name === 'make_app' && result.match(/\[(app-[\w-]+)\]/)
    if (app) return <MiniApp id={app[1]} title={String(a.title ?? 'Uygulama')} />
    const made = name === 'make_image' && result.match(/\[(image-[\w-]+)\]/)
    if (made) return <Made id={made[1]} alt={String(a.prompt ?? '')} />
    if (name === 'plot' && Array.isArray(a.expressions)) return <Plot {...a} />
    if (name === 'show_3d' && Array.isArray(a.parts)) return <Suspense fallback={<div className="visual scene" />}><Scene title={a.title} parts={a.parts} style={a.style} /></Suspense>
    if (name === 'simulate') return <Simulation kind={String(a.kind)} values={a.values} />
  }
  return (
    <details className={bad ? 'did bad' : 'did'}>
      <summary>{bad ? `Olmadı: ${name}` : (DID[name]?.(a) ?? name)}</summary>
      <pre>{result}</pre>
    </details>
  )
}

export function Approval({ ask, about }: { ask: NonNullable<State['asking']>; about?: string }) {
  return (
    <div className="approval" role="alertdialog" aria-label={ask.title}>
      {about && <small>{about}</small>}
      <strong>{ask.title}</strong>
      {ask.detail && <p>{ask.detail}</p>}
      {ask.image && <img src={ask.image} alt="Sayfanın şu anki hâli" />}
      {ask.code && <pre>{ask.code}</pre>}
      {ask.removed != null && <pre className="minus">{ask.removed}</pre>}
      {ask.added != null && <pre className="plus">{ask.added}</pre>}
      <div className="row">
        {ask.browser && <button className="primary" onClick={() => void host.browserShow(true).catch(() => {})}>Tarayıcıyı aç</button>}
        <button className={ask.browser ? '' : 'primary'} onClick={() => ask.answer(true)}>{ask.yes}</button>
        <button onClick={() => ask.answer(false)}>Hayır</button>
        {ask.always && <button className="quiet" onClick={() => ask.answer(true, true)}>{ask.always}</button>}
        {ask.allow && <button className="quiet" onClick={() => ask.answer(true, true)}>{ask.allow === 'filesAllowed' ? 'Dosyalara hep izin ver' : 'Iris kapanana kadar sorma'}</button>}
      </div>
    </div>
  )
}

/** A phone or tablet: it has a camera at hand. */
const TOUCH = matchMedia('(pointer: coarse)').matches

function Composer({ id, first, onType }: { id: string | null; /** Nothing has been said yet: the start screen turns into the conversation. */ first?: boolean; onType?: (t: string) => void }) {
  const [text, setText] = useState('')
  const [pics, setPics] = useState<string[]>([])
  const [files, setFiles] = useState<{ name: string; text: string }[]>([])
  const [bad, setBad] = useState('')
  const busy = useIris((s) => !!id && !!s.running[id])
  const draft = useIris((s) => s.draft)
  const workshop = useIris((s) => s.workshopOpen)
  const nick = useIris((s) => s.settings.nick)
  const work = isWork(id)
  const area = useRef<HTMLTextAreaElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const camera = useRef<HTMLInputElement>(null)
  // On a phone the keyboard would cover half of it.
  useEffect(() => { if (matchMedia('(hover: hover)').matches) area.current?.focus() }, [id])
  useEffect(() => {
    if (!draft) return
    setText((t) => (t.trim() ? `${draft}\n${t}` : draft))
    patch({ draft: '' })
    area.current?.focus()
  }, [draft])
  const add = async (got: Iterable<File>) => {
    setBad('')
    for (const f of [...got].slice(0, 4)) {
      try {
        const g = await readGiven(f)
        if (g.images.length) setPics((p) => [...p, ...g.images].slice(0, 4))
        if (g.text) setFiles((l) => [...l, { name: g.name, text: g.text }].slice(0, 2))
      } catch (e) { setBad((e as Error).message) }
    }
  }
  const go = (say = text.trim() || (files.length ? 'Bu dosyaya bak.' : '')) => {
    if (!say && !pics.length) return
    if (work) tellWork(id!, say)
    else if (busy) {
      if (pics.length || files.length) return // a picture has to wait for its turn
      steer(id!, say)
    } else if (first) cut(() => void send(id, say, pics, { files }))
    else void send(id, say, pics, { files })
    setText('')
    setPics([])
    setFiles([])
  }
  return (
    <form className={busy ? 'composer busy' : 'composer'} onSubmit={(e) => { e.preventDefault(); go() }} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void add(e.dataTransfer.files) }}>
      {bad && <p className="none" role="alert">{bad}</p>}
      {pics.length + files.length > 0 && (
        <div className="pics">
          {files.map((f, i) => <button type="button" className="filechip" key={f.name + i} aria-label={`Kaldır: ${f.name}`} onClick={() => setFiles(files.filter((_, k) => k !== i))}>{f.name}<X size={14} /></button>)}
          {pics.map((p, i) => <button type="button" key={i} aria-label="Resmi kaldır" onClick={() => setPics(pics.filter((_, k) => k !== i))}><img src={p} alt="" /><X size={14} /></button>)}
        </div>
      )}
      {pics.length + files.length > 0 && !text.trim() && !busy && <div className="deeds">{deeds({ images: pics, text: files[0]?.text ?? '' }).map(([n, say]) => <button type="button" key={n} onClick={() => go(say)}>{n}</button>)}</div>}
      <textarea
        ref={area}
        rows={1}
        value={text}
        aria-label="Iris'e yaz"
        placeholder={work ? 'Bu işle ilgili bir şey söyle' : busy ? 'Araya gir, yön ver' : nick ? `${nick} seni dinliyor` : "Iris'e yaz"}
        onChange={(e) => { setText(e.target.value); onType?.(e.target.value) }}
        onPaste={(e) => void add(e.clipboardData.files)}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); go() } }}
      />
      <div className="row">
        <input ref={file} type="file" accept={PICKABLE} multiple hidden onChange={(e) => { void add([...(e.target.files ?? [])]); e.target.value = '' }} />
        <button type="button" className="icon" hidden={work} aria-label="Dosya ekle" title="Fotoğraf, PDF ya da yazı ekle" onClick={() => file.current!.click()}><Paperclip size={18} strokeWidth={1.75} /></button>
        <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { void add([...(e.target.files ?? [])]); e.target.value = '' }} />
        {TOUCH && !work && <button type="button" className="icon" aria-label="Fotoğraf çek" onClick={() => camera.current!.click()}><Camera size={20} strokeWidth={1.75} /></button>}
        <button type="button" className="icon" aria-label="Atölye" title="Atölye: dosyalar ve kod" aria-pressed={workshop} hidden={id === MAIN || work || onWeb} onClick={() => { patch({ workshopOpen: !workshop }); if (id) editChat(id, { workshop: !workshop }) }}><Hammer size={18} strokeWidth={1.75} /></button>
        <span className="grow" />
        <button type="button" className="icon" hidden={work || onWeb} aria-label="Sesli konuş" title="Sesli konuş" onClick={() => cut(async () => { await openChat(MAIN); patch({ talking: true }) }, 'voice')}><Mic size={18} strokeWidth={1.75} /></button>
        {busy && !work && !text.trim() ? <button type="button" className="go" aria-label="Durdur" onClick={() => stop(id!)}><Square size={14} fill="currentColor" /></button> : <button className="go" aria-label="Gönder" disabled={!text.trim() && !pics.length && !files.length}><ArrowUp size={20} strokeWidth={2.25} /></button>}
      </div>
    </form>
  )
}

const IDEAS = ['Bana oynayabileceğim küçük bir oyun yap', 'Dört zamanlı motoru 3D göster', 'Üslü sayılardan beni test et']
const START = ['Her sabah 8’de bana günümü anlat', 'Yarınki sınavımdan sonra nasıl geçti diye sor', onWeb ? 'Bana oynayabileceğim küçük bir oyun yap' : 'Ekranıma bak, ne yapmam gerektiğini göster']
const NONE: Msg[] = []

const WORKING: Record<string, string> = { web_search: 'Arıyorum', read_page: 'Okuyorum', look_at_screen: 'Ekranına bakıyorum', search_mail: 'Postana bakıyorum', browser: 'Tarayıcıdayım', program: 'Programdayım', make_app: 'Uygulamanı kuruyorum, bir dakika sürebilir', save_document: 'Belgeyi kaydediyorum', plan: 'Planlıyorum', run_command: 'Çalıştırıyorum' }

/** What Iris is at, read from the last thing it did. */
export function doing(msgs: Msg[]): string {
  const call = msgs.findLast((m) => m.role === 'assistant')?.tool_calls?.at(-1)?.function
  if (!call || msgs.at(-1)?.role === 'user') return 'Düşünüyorum'
  let a: Record<string, string> = {}
  try { a = JSON.parse(call.arguments) } catch { /* still being written */ }
  if (call.name === 'web_search' && a.query) return `Arıyorum: ${a.query}`
  return VISUALS.includes(call.name) ? 'Çiziyorum' : (WORKING[call.name] ?? 'Hallediyorum')
}

/** Why Iris wrote this by itself. */
function From({ m }: { m: Msg }) {
  const w = useIris((s) => s.works.find((x) => x.id === m.from))
  const hush = useIris((s) => s.settings.hush)
  const what = textOf(m).slice(0, 140)
  if (isWork(m.from ?? null)) return <div className="from"><span>{w ? w.title : 'Silinmiş bir iş'}</span>{w && <button onClick={() => cut(() => openChat(w.id))}>İşi aç</button>}</div>
  return <div className="from"><span>{m.from === 'film' ? 'Haftanın filmi' : m.from === 'watch' ? 'Takip ettiğim bir şey' : 'Kendiliğimden yazdım'}</span>{m.from === 'own' && (hush.includes(what) ? <span>Tamam, böyle şeyler yazmam</span> : <button onClick={() => saveSettings({ hush: [...hush, what].slice(-30) })}>Böyle şeyler yazma</button>)}</div>
}

function Welcome({ id }: { id: string | null }) {
  const name = useIris((s) => s.settings.name)
  const [typed, setTyped] = useState('')
  const mark = useRef<HTMLDivElement>(null)
  // The eye follows the pointer.
  const look = (e: PointerEvent) => {
    mark.current?.style.setProperty('--x', String(e.clientX / innerWidth - 0.5))
    mark.current?.style.setProperty('--y', String(e.clientY / innerHeight - 0.5))
  }
  return (
    <div className="welcome" onPointerMove={look}>
      <div className="welcome-mark" ref={mark}><Aperture size={560} open={Math.min(0.62 + typed.length * 0.012, 1)} /></div>
      <div className="welcome-text">
        <Title text={id ? `Buradayım${name ? `, ${name}` : ''}.` : name ? `Ne yapıyoruz, ${name}?` : 'Ne yapıyoruz?'} />
        <Composer id={id} first onType={setTyped} />
        <div className="ideas">{(id ? START : IDEAS).map((t) => <button key={t} onClick={() => cut(() => void send(id, t))}>{t}</button>)}</div>
      </div>
    </div>
  )
}

/** A headline that comes into focus word by word. */
export const Title = ({ text }: { text: string }) => <h1 className="focus" aria-label={text}>{text.split(' ').map((w, i) => <span key={i} aria-hidden style={{ animationDelay: `${120 + i * 90}ms` }}>{w} </span>)}</h1>

export function ChatView() {
  const id = useIris((s) => s.current)
  const msgs = useIris((s) => (s.current ? s.messages[s.current] : undefined)) ?? NONE
  const busy = useIris((s) => !!s.current && !!s.running[s.current])
  const error = useIris((s) => (s.current ? s.errors[s.current] : ''))
  const work = useIris((s) => s.works.find((w) => w.id === s.current))
  const asking = useIris((s) => (isWork(s.current) ? s.asks[s.current] : s.asking))
  const pending = useIris((s) => (s.current ? s.pending[s.current] : undefined))
  const met = useIris((s) => s.settings.met)
  const end = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  useEffect(() => { stick.current = true }, [id])
  // Only what arrives from now on comes in with a movement, not the whole past.
  const [live, setLive] = useState('')
  useEffect(() => { const t = setTimeout(() => setLive(id ?? ''), 600); return () => clearTimeout(t) }, [id])
  useEffect(() => { if (stick.current) end.current?.scrollIntoView({ block: 'end' }) }, [msgs, asking, error, busy, pending])

  if (id === MAIN && !met) return <Meet />
  if (!id || (id === MAIN && !busy && !error && !msgs.some((m) => !m.wake))) return <Welcome key={id} id={id} />

  const answerWith = (t: string) => void send(id, t)
  const results = new Map(msgs.filter((m) => m.role === 'tool').map((m) => [m.tool_call_id, textOf(m)]))
  const last = msgs.at(-1)
  const thinking = busy && !asking && !(last?.role === 'assistant' && last.content)
  const goal = work ? msgs.findIndex((m) => m.role === 'user' && !m.wake) : -1
  return (
    <div className={busy ? 'chat busy' : 'chat'}>
      {work && <WorkHead w={work} />}
      <div className="scroll" onScroll={(e) => { const t = e.currentTarget; stick.current = t.scrollHeight - t.scrollTop - t.clientHeight < 80 }}>
        <div className={live === id ? 'thread live' : 'thread'} key={id}>
          {msgs.map((m, i) => {
            if (m.hidden || m.wake || m.role === 'tool' || i === goal) return null
            if (m.role === 'user') return <div key={i} className="me">{imagesOf(m).map((u, k) => <img key={k} src={u} alt="Gönderdiğin resim" />)}{m.files?.map((f) => <span className="filechip" key={f.name}>{f.name}</span>)}<p>{textOf(m)}</p></div>
            return (
              <div key={i} className={busy && i === msgs.length - 1 && m.content ? 'iris writing' : 'iris'}>
                {m.from && <From m={m} />}
                {textOf(m) && <Ui text={textOf(m)} live={busy && i === msgs.length - 1} ask={busy ? undefined : answerWith} />}
                {m.tool_calls?.map((c) => <Action key={c.id} call={c} result={results.get(c.id)} />)}
                {i === msgs.length - 1 && !busy && textOf(m) && <button className="icon copy" aria-label="Kopyala" title="Kopyala" onClick={() => void navigator.clipboard.writeText(plain(textOf(m)))}><Copy size={15} /></button>}
              </div>
            )
          })}
          {thinking && <div className="thinking" role="status" aria-label="Iris düşünüyor"><Aperture size={28} busy /><span>{doing(msgs)}</span></div>}
          {pending?.map((t, i) => <div key={`p${i}`} className="me pending"><p>{t}</p><small>Birazdan göreceğim</small></div>)}
          {work?.state === 'failed' && <div className="error" role="alert"><p>{work.result}</p></div>}
          {asking && <Approval ask={asking} />}
          {error && !work && <div className="error" role="alert"><p>{error}</p><button onClick={() => void send(id, '')}>Tekrar dene</button><button onClick={() => patch({ view: 'settings', errors: { ...getState().errors, [id]: '' } })}>Ayarlar</button></div>}
          <div ref={end} />
        </div>
      </div>
      <Composer id={id} />
    </div>
  )
}
