import DOMPurify from 'dompurify'
import { Archive, ArrowLeft, ChevronLeft, ChevronRight, FileText, Folder, Forward, Inbox, Mail as Letter, MailOpen, OctagonAlert, Paperclip, Pencil, RefreshCw, Reply, ReplyAll, Search, Send, Star, Trash2, X, type LucideIcon } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Aperture } from './Aperture'
import { clean, GoogleConnect, MailConnect, SourceSwitch } from './Connect'
import { host, type Account, type MailDraft, type MailFolder, type MailFull, type MailRow, type Person } from './host'
import { useIris } from './store'

const PAGE = 50
const ROLES: [string, string, LucideIcon][] = [
  ['inbox', 'Gelen kutusu', Inbox], ['starred', 'Yıldızlı', Star], ['sent', 'Gönderilenler', Send], ['drafts', 'Taslaklar', FileText],
  ['archive', 'Arşiv', Archive], ['spam', 'Spam', OctagonAlert], ['trash', 'Çöp kutusu', Trash2],
]

type Place = { key: string; id: string; query: string; label: string; role: string; icon: LucideIcon; unread: number }

function places(folders: MailFolder[]): Place[] {
  const known = ROLES.flatMap(([role, label, icon]): Place[] => {
    const f = folders.find((x) => x.role === role)
    if (f) return [{ key: f.id, id: f.id, query: '', label, role, icon, unread: f.unread }]
    return role === 'starred' ? [{ key: 'starred', id: 'INBOX', query: 'is:starred', label, role, icon, unread: 0 }] : []
  })
  const rest = folders.filter((f) => !known.some((k) => k.id === f.id)).map((f): Place => ({ key: f.id, id: f.id, query: '', label: f.name.replace(/^\[G[^\]]*\]\//, ''), role: '', icon: Folder, unread: 0 }))
  return [...known, ...rest]
}

const who = (p?: Person | null) => p?.name || p?.email || '(Bilinmiyor)'
const full = (p: Person) => (p.name ? `"${p.name.replace(/["\\]/g, '')}" <${p.email}>` : p.email)

function when(ms: number) {
  const d = new Date(ms)
  const now = new Date()
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })
  return d.toLocaleDateString('tr-TR', d.getFullYear() === now.getFullYear() ? { day: 'numeric', month: 'short' } : { day: '2-digit', month: '2-digit', year: 'numeric' })
}
const longDate = (ms: number) => new Date(ms).toLocaleString('tr-TR', { dateStyle: 'long', timeStyle: 'short' })
const size = (n: number) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1000))} KB`)

const Icon = ({ label, of: Of, act, pressed }: { label: string; of: LucideIcon; act: () => void; pressed?: boolean }) => (
  <button type="button" className="icon" aria-label={label} title={label} aria-pressed={pressed} onClick={(e) => { e.stopPropagation(); act() }}><Of size={18} strokeWidth={1.75} fill={pressed ? 'currentColor' : 'none'} /></button>
)

// ---------------------------------------------------------------- one message

/** Someone else's HTML: cleaned, in a frame that runs no scripts, and loading nothing from outside unless asked. */
function Html({ html }: { html: string }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const watch = useRef<ResizeObserver | null>(null)
  const [pictures, setPictures] = useState(false)
  const outside = /<img[^>]+src=["']?https?:|url\(["']?https?:/i.test(html)
  const doc = useMemo(() => {
    const body = DOMPurify.sanitize(html, { WHOLE_DOCUMENT: true, USE_PROFILES: { html: true }, FORBID_TAGS: ['form', 'input', 'button', 'textarea', 'select', 'video', 'audio', 'base', 'meta', 'link'] })
    return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:${pictures ? ' https:' : ''}"><style>body{margin:20px;font:15px/1.55 system-ui,sans-serif;color:#1c1c1c;background:#fff;overflow-wrap:anywhere}img{max-width:100%;height:auto}</style>${body}`
  }, [html, pictures])
  useEffect(() => () => watch.current?.disconnect(), [])
  const ready = () => {
    const d = frame.current?.contentDocument
    if (!d) return
    const fit = () => { if (frame.current) frame.current.style.height = `${d.documentElement.scrollHeight}px` }
    watch.current?.disconnect()
    watch.current = new ResizeObserver(fit)
    watch.current.observe(d.body)
    fit()
    d.addEventListener('click', (e) => {
      const a = (e.target as Element).closest?.('a')
      if (!a) return
      e.preventDefault()
      void host.openUrl(a.href).catch(() => {})
    })
  }
  return (
    <>
      {outside && !pictures && <button className="quiet pictures" onClick={() => setPictures(true)}>Resimleri göster</button>}
      <iframe ref={frame} className="mail-html" title="İleti" sandbox="allow-same-origin" srcDoc={doc} onLoad={ready} />
    </>
  )
}

const Plain = ({ text }: { text: string }) => (
  <div className="mail-text">{text.split(/(https?:\/\/[^\s<>"]+)/).map((t, i) => (i % 2 ? <a key={i} href={t} onClick={(e) => { e.preventDefault(); void host.openUrl(t) }}>{t}</a> : t))}</div>
)

type Moves = { archive?: () => void; spam?: () => void; trash?: () => void; unread: () => void }

function Message({ account, folder, row, me, moves, back, write }: { account: Account; folder: string; row: MailRow; me: string; moves: Moves; back: () => void; write: (d: Partial<MailDraft>) => void }) {
  const [m, setM] = useState<MailFull | null>(null)
  const [note, setNote] = useState('')
  useEffect(() => {
    let on = true
    host.mailRead(account, folder, row.uid).then((x) => on && setM(x), (e) => on && setNote(clean(e)))
    return () => { on = false }
  }, [account, folder, row.uid])
  const answer = (all: boolean) => {
    if (!m) return
    const mine = (p: Person) => p.email.toLowerCase() === me.toLowerCase()
    const to = m.replyTo ?? m.from
    // Answering my own message goes to the people I wrote to.
    const target = to && mine(to) ? m.to : to ? [to] : []
    const cc = all ? [...m.to, ...m.cc].filter((p) => !mine(p) && !target.some((t) => t.email === p.email)) : []
    write({
      to: target.map(full).join(', '), cc: cc.map(full).join(', '), subject: /^(re|ynt|aw):/i.test(m.subject) ? m.subject : `Ynt: ${m.subject}`, inReplyTo: m.messageId ?? undefined,
      text: `\n\n${longDate(m.date)}, ${who(m.from)} yazdı:\n${m.text.trim().split('\n').map((l) => `> ${l}`).join('\n')}`,
    })
  }
  const pass = () => m && write({ subject: `İlt: ${m.subject}`, text: `\n\n---------- İletilen ileti ----------\nKimden: ${m.from ? full(m.from) : ''}\nTarih: ${longDate(m.date)}\nKonu: ${m.subject}\n\n${m.text}` })
  return (
    <div className="mail-open">
      <div className="mail-bar">
        <Icon label="Geri" of={ArrowLeft} act={back} />
        {moves.archive && <Icon label="Arşivle" of={Archive} act={moves.archive} />}
        {moves.spam && <Icon label="Spam" of={OctagonAlert} act={moves.spam} />}
        {moves.trash && <Icon label="Çöpe at" of={Trash2} act={moves.trash} />}
        <Icon label="Okunmadı yap" of={Letter} act={moves.unread} />
      </div>
      <article>
        <h2>{row.subject || '(Konu yok)'}</h2>
        <header>
          <span className="avatar" aria-hidden="true">{who(row.from)[0]?.toLocaleUpperCase('tr')}</span>
          <div><strong>{who(row.from)}</strong> <small>{row.from?.email}</small><p>{m ? `Kime: ${[...m.to, ...m.cc].map(who).join(', ')}` : ' '}</p></div>
          <time>{longDate(row.date)}</time>
        </header>
        {note && <p role="alert" className="bad">{note}</p>}
        {!m && !note && <Aperture size={28} busy />}
        {m && (m.html ? <Html html={m.html} /> : <Plain text={m.text} />)}
        {m && m.files.length > 0 && (
          <div className="row">
            {m.files.map((f) => <button key={f.index} className="file" onClick={() => void host.mailSaveFile(account, folder, row.uid, f.index).catch((e) => setNote(clean(e)))}><Paperclip size={15} />{f.name} <small>{size(f.size)}</small></button>)}
          </div>
        )}
        {m && (
          <div className="row answers">
            <button onClick={() => answer(false)}><Reply size={16} />Yanıtla</button>
            {m.to.length + m.cc.length > 1 && <button onClick={() => answer(true)}><ReplyAll size={16} />Tümünü yanıtla</button>}
            <button onClick={pass}><Forward size={16} />İlet</button>
          </div>
        )}
      </article>
    </div>
  )
}

// ---------------------------------------------------------------- writing

const MAX_FILES = 18e6

const toBase64 = (f: File) =>
  new Promise<string>((ok, no) => {
    const r = new FileReader()
    r.onload = () => ok(String(r.result).split(',')[1] ?? '')
    r.onerror = () => no(r.error)
    r.readAsDataURL(f)
  })

function Compose({ account, start, close }: { account: Account; start: Partial<MailDraft>; close: (sent: boolean) => void }) {
  const name = useIris((s) => s.settings.name)
  const [d, setD] = useState<MailDraft>({ to: '', cc: '', subject: '', text: '', ...start })
  const [files, setFiles] = useState<File[]>([])
  const [cc, setCc] = useState(!!start.cc)
  const [busy, setBusy] = useState(false)
  const [sure, setSure] = useState(false)
  const [note, setNote] = useState('')
  const pick = useRef<HTMLInputElement>(null)
  const set = (p: Partial<MailDraft>) => setD((x) => ({ ...x, ...p }))
  const touched = files.length > 0 || (['to', 'cc', 'subject', 'text'] as const).some((k) => d[k] !== (start[k] ?? ''))
  const send = async () => {
    setBusy(true)
    setNote('')
    try {
      const packed = await Promise.all(files.map(async (f) => ({ name: f.name, mime: f.type || 'application/octet-stream', data: await toBase64(f) })))
      await host.mailSend(account, name, { ...d, files: packed })
      close(true)
    } catch (e) {
      setNote(clean(e))
      setBusy(false)
    }
  }
  return (
    <form className="compose" aria-label="Yeni ileti" onSubmit={(e) => { e.preventDefault(); void send() }}>
      <header><strong>{start.inReplyTo ? 'Yanıt' : 'Yeni ileti'}</strong>{sure ? <><button type="button" onClick={() => close(false)}>Sil</button><button type="button" className="quiet" onClick={() => setSure(false)}>Vazgeç</button></> : <Icon label="Kapat" of={X} act={() => (touched ? setSure(true) : close(false))} />}</header>
      <div className="line"><input autoFocus={!start.to} required aria-label="Kime" placeholder="Kime" value={d.to} onChange={(e) => set({ to: e.target.value })} />{!cc && <button type="button" className="quiet" onClick={() => setCc(true)}>Cc</button>}</div>
      {cc && <div className="line"><input aria-label="Cc" placeholder="Cc" value={d.cc} onChange={(e) => set({ cc: e.target.value })} /></div>}
      <div className="line"><input aria-label="Konu" placeholder="Konu" value={d.subject} onChange={(e) => set({ subject: e.target.value })} /></div>
      <textarea autoFocus={!!start.to} aria-label="İleti" value={d.text} onChange={(e) => set({ text: e.target.value })} onFocus={(e) => { if (!touched) { e.currentTarget.setSelectionRange(0, 0); e.currentTarget.scrollTop = 0 } }} />
      {files.length > 0 && <div className="row">{files.map((f, i) => <button type="button" key={i} className="file" aria-label={`Eki kaldır: ${f.name}`} onClick={() => setFiles(files.filter((_, k) => k !== i))}>{f.name}<X size={14} /></button>)}</div>}
      {note && <p role="alert" className="bad">{note}</p>}
      <div className="row">
        <button className="primary" disabled={busy}>{busy ? 'Gönderiliyor' : 'Gönder'}</button>
        <Icon label="Dosya ekle" of={Paperclip} act={() => pick.current!.click()} />
        <input ref={pick} type="file" multiple hidden onChange={(e) => {
          const all = [...files, ...(e.target.files ?? [])]
          e.target.value = ''
          if (all.reduce((n, f) => n + f.size, 0) > MAX_FILES) setNote('Ekler en fazla 18 MB olabilir.')
          else setFiles(all)
        }} />
      </div>
    </form>
  )
}

// ---------------------------------------------------------------- the mailbox

function Mailbox({ account, me, leave }: { account: Account; me: string; leave: () => void }) {
  const [folders, setFolders] = useState<MailFolder[]>([])
  const [key, setKey] = useState('INBOX')
  const [typed, setTyped] = useState('')
  const [query, setQuery] = useState('')
  const [skip, setSkip] = useState(0)
  const [version, setVersion] = useState(0)
  const [list, setList] = useState<{ total: number; items: MailRow[] } | null>(null)
  const [open, setOpen] = useState<MailRow | null>(null)
  const [draft, setDraft] = useState<Partial<MailDraft> | null>(null)
  const [note, setNote] = useState('')
  const all = useMemo(() => places(folders), [folders])
  const place = all.find((p) => p.key === key)
  const id = place?.id ?? 'INBOX'
  const q = query || place?.query || ''
  const asked = useRef(0)

  useEffect(() => {
    const mine = ++asked.current
    void (async () => {
      try {
        const got = await host.mailList(account, id, q, skip)
        if (mine !== asked.current) return
        setList(got)
        setNote('')
        const f = await host.mailFolders(account)
        if (mine === asked.current) setFolders(f)
      } catch (e) {
        if (mine !== asked.current) return
        if (clean(e) === 'not-connected') leave()
        else setNote(clean(e))
      }
    })()
  }, [account, id, q, skip, version])
  useEffect(() => {
    const t = setInterval(() => document.hidden || setVersion((v) => v + 1), 60_000)
    return () => clearInterval(t)
  }, [])

  const go = (p: { key?: string; query?: string; skip?: number }) => {
    if (p.key) setKey(p.key)
    setQuery(p.query ?? '')
    if (!p.query) setTyped('')
    setSkip(p.skip ?? 0)
    setList(null)
    setOpen(null)
  }
  const edit = (uid: number, p: Partial<MailRow>) => setList((l) => l && { ...l, items: l.items.map((r) => (r.uid === uid ? { ...r, ...p } : r)) })
  const mark = (r: MailRow, name: 'seen' | 'starred', on: boolean) => {
    edit(r.uid, { [name]: on })
    host.mailFlag(account, id, r.uid, name, on).catch((e) => { edit(r.uid, { [name]: !on }); setNote(clean(e)) })
  }
  const move = (r: MailRow, role: string) => {
    const to = folders.find((f) => f.role === role)?.id
    if (!to || to === id) return undefined
    return () => {
      setOpen(null)
      setList((l) => l && { total: l.total - 1, items: l.items.filter((x) => x.uid !== r.uid) })
      host.mailMove(account, id, r.uid, to).catch((e) => setNote(clean(e))).finally(() => setVersion((v) => v + 1))
    }
  }
  const moves = (r: MailRow): Moves => ({ archive: move(r, 'archive'), spam: move(r, 'spam'), trash: move(r, 'trash'), unread: () => { mark(r, 'seen', false); setOpen(null) } })
  const outgoing = place?.role === 'sent' || place?.role === 'drafts'

  return (
    <>
      <aside className="suite-side">
        <button className="create" onClick={() => setDraft({})}><Pencil size={20} strokeWidth={1.75} />Oluştur</button>
        <nav aria-label="Posta kutuları">
          {all.map((p) => <button key={p.key} aria-current={key === p.key && !query} onClick={() => go({ key: p.key })}><p.icon size={18} strokeWidth={1.75} /><span>{p.label}</span>{p.unread > 0 && <b>{p.unread}</b>}</button>)}
        </nav>
        <p className="account"><span title={me}>{me}</span><button className="quiet" onClick={() => void host.mailDisconnect(account).catch(() => {}).then(leave)}>Bağlantıyı kes</button></p>
      </aside>
      <div className="suite-main">
        {open ? (
          <Message key={open.uid} account={account} folder={id} row={open} me={me} moves={moves(open)} back={() => setOpen(null)} write={setDraft} />
        ) : (
          <>
            <div className="mail-bar">
              <form className="search" role="search" onSubmit={(e) => { e.preventDefault(); go({ query: typed.trim() }) }}><Search size={18} strokeWidth={1.75} /><input type="search" placeholder="Postada ara" aria-label="Postada ara" value={typed} onChange={(e) => { setTyped(e.target.value); if (!e.target.value && query) go({}) }} /></form>
              <Icon label="Yenile" of={RefreshCw} act={() => setVersion((v) => v + 1)} />
              {list && list.total > 0 && <span className="count">{skip + 1}-{Math.min(skip + PAGE, list.total)} / {list.total}</span>}
              {skip > 0 && <Icon label="Daha yeni" of={ChevronLeft} act={() => go({ query, skip: skip - PAGE })} />}
              {list && skip + PAGE < list.total && <Icon label="Daha eski" of={ChevronRight} act={() => go({ query, skip: skip + PAGE })} />}
            </div>
            {note && <p role="alert" className="bad">{note}</p>}
            {!list && !note && <div className="wait"><Aperture size={36} busy /></div>}
            {list && !list.items.length && <p className="none wait">{query ? 'Bir şey bulunamadı.' : 'Burası boş.'}</p>}
            <ul className="mails">
              {list?.items.map((r) => {
                const m = moves(r)
                return (
                  <li key={r.uid} className={r.seen ? '' : 'unread'}>
                    <Icon label={r.starred ? 'Yıldızı kaldır' : 'Yıldızla'} of={Star} pressed={r.starred} act={() => mark(r, 'starred', !r.starred)} />
                    <button className="mail-row" onClick={() => { edit(r.uid, { seen: true }); setOpen({ ...r, seen: true }) }}>
                      <span className="from">{outgoing ? `Kime: ${who(r.to)}` : who(r.from)}</span>
                      <span className="what"><b>{r.subject || '(Konu yok)'}</b>{r.preview && <i> - {r.preview}</i>}</span>
                      <time>{when(r.date)}</time>
                    </button>
                    <span className="acts">
                      {m.archive && <Icon label="Arşivle" of={Archive} act={m.archive} />}
                      {m.trash && <Icon label="Çöpe at" of={Trash2} act={m.trash} />}
                      <Icon label={r.seen ? 'Okunmadı yap' : 'Okundu yap'} of={r.seen ? Letter : MailOpen} act={() => mark(r, 'seen', !r.seen)} />
                    </span>
                  </li>
                )
              })}
            </ul>
          </>
        )}
      </div>
      {draft && <Compose key={JSON.stringify(draft)} account={account} start={draft} close={(sent) => { setDraft(null); if (sent) setVersion((v) => v + 1) }} />}
    </>
  )
}

export function MailPage() {
  const account = useIris((s) => s.settings.mail)
  const [me, setMe] = useState<string | null | undefined>()
  const check = () => void host.mailAccount(account).then(setMe, () => setMe(null))
  useEffect(() => { setMe(undefined); check() }, [account])
  let body: ReactNode = null
  if (me) body = <Mailbox key={account} account={account} me={me} leave={() => setMe(null)} />
  else if (me === null) body = account === 'google' ? <GoogleConnect onDone={check} /> : <MailConnect onDone={check} />
  return (
    <section className={me ? 'suite' : 'suite bare'}>
      <header className="suite-top"><h1>Posta</h1><span className="grow" /><SourceSwitch which="mail" /></header>
      {body}
    </section>
  )
}
