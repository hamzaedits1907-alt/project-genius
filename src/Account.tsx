// The account in the settings, what the owner has to tell, and a word back to them.
import { X } from 'lucide-react'
import { useState } from 'react'
import { deviceId, inWords, rpc, signOut, SITE, useCloud } from './cloud'
import { host, inApp } from './host'
import { cycle } from './sync'

const when = (iso: string) => { const m = Math.round((Date.now() - +new Date(iso)) / 60_000); return m < 15 ? 'şimdi' : m < 60 * 24 ? `${Math.max(1, Math.round(m / 60))} saat önce` : `${Math.round(m / 1440)} gün önce` }

export function NewsBar() {
  const news = useCloud((c) => c.access?.news)
  const answers = useCloud((c) => c.access?.answers)
  const [read, setRead] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('iris-read') ?? '[]') } catch { return [] } })
  const list = [...(news ?? []).map((n) => ({ id: n.id, title: n.title, body: n.body })), ...(answers ?? []).map((a) => ({ id: `a${a.id}`, title: 'Yazdığına cevap geldi', body: a.answer }))].filter((n) => !read.includes(n.id))
  const n = list[0]
  if (!n) return null
  const done = () => { const r = [...read, n.id].slice(-100); setRead(r); localStorage.setItem('iris-read', JSON.stringify(r)) }
  return <div className="newsbar" role="status"><p><strong>{n.title}</strong>{n.body && <span>{n.body}</span>}</p><button className="icon" aria-label="Kapat" onClick={done}><X size={18} /></button></div>
}

function Say() {
  const [kind, setKind] = useState('idea')
  const [text, setText] = useState('')
  const [note, setNote] = useState('')
  return (
    <form className="form" onSubmit={(e) => { e.preventDefault(); rpc('iris_say', { p_kind: kind, p_body: text.trim(), p_version: `${__VERSION__} ${inApp ? 'app' : 'web'}` }).then(() => { setText(''); setNote('Ulaştı, sağ ol.') }, (x) => setNote(inWords(x))) }}>
      <div className="seg" role="radiogroup" aria-label="Ne hakkında">{[['idea', 'Fikir'], ['bug', 'Hata'], ['love', 'Beğendim']].map(([k, t]) => <button type="button" key={k} role="radio" aria-checked={kind === k} onClick={() => setKind(k)}>{t}</button>)}</div>
      <textarea rows={3} maxLength={2000} value={text} onChange={(e) => { setText(e.target.value); setNote('') }} aria-label="Mesajın" placeholder="Ne olsa daha iyi olurdu, ne bozuk?" />
      <div className="row"><button disabled={!text.trim()}>Gönder</button><small role="status">{note}</small></div>
    </form>
  )
}

export function AccountSettings() {
  const user = useCloud((c) => c.user)
  const a = useCloud((c) => c.access)
  const synced = useCloud((c) => c.synced)
  const trouble = useCloud((c) => c.trouble)
  const [sure, setSure] = useState(false)
  const [note, setNote] = useState('')
  if (!user) return null
  const shown = trouble === 'full' ? 'Buluttaki yerin doldu. Eski konuşmaları silersen devam eder.' : trouble ? 'Eşitleyemedim, birazdan yine deneyeceğim.' : synced ? 'Her şey eşit.' : 'Eşitliyorum.'
  return (
    <>
      <h2>Hesap</h2>
      <div className="field"><span>{user.email}</span><small role="status">{shown}</small>
        <div className="row"><button type="button" onClick={() => void cycle()}>Şimdi eşitle</button>{a?.admin && <button type="button" onClick={() => void host.openUrl(`${inApp ? SITE : location.origin}/admin`)}>Yönetim paneli</button>}<button type="button" className="quiet" onClick={signOut}>Çıkış yap</button></div>
      </div>
      {a?.devices && <div className="field"><span>Cihazların</span><ul className="rows">{a.devices.slice(0, 6).map((d) => <li key={d.id}><span>{d.kind === 'app' ? 'Windows uygulaması' : d.label}{d.id === deviceId() ? ' (bu)' : ''}</span><small>{when(d.seen)}</small></li>)}</ul></div>}
      {inApp && <p className="lead">Telefonundan da kullanabilirsin: <a href={`${SITE}/app/`} onClick={(e) => { e.preventDefault(); void host.openUrl(`${SITE}/app/`) }}>{SITE.slice(8)}/app</a> adresini telefonda aç, aynı hesapla gir, sonra tarayıcı menüsünden “Ana ekrana ekle” de.</p>}
      <div className="field"><span>Buluttaki verilerin</span><small>Bu cihazdakiler kalır. Diğer cihazların yeniden açılınca kendilerindekini tekrar gönderebilir.</small>
        <div className="row">{sure ? <button type="button" className="danger" onClick={() => rpc('iris_wipe').then(() => { setSure(false); setNote('Silindi.') }, (e) => setNote(inWords(e)))}>Evet, hepsini sil</button> : <button type="button" onClick={() => setSure(true)}>Buluttan sil</button>}<small>{note}</small></div>
      </div>
      <h2>Bana yaz</h2>
      <Say />
    </>
  )
}
