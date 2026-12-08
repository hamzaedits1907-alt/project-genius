// Friends and visits: the little one carries a note to a friend's computer and comes home with an answer.
// What others write is only ever shown, never given to the AI.
import { Copy, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import { getCloud, inWords, rpc } from './cloud'
import { gated, host, inApp } from './host'
import { getState, patch, useIris, type Meet } from './store'

const welcomed = new Set<number>()
export async function meet(): Promise<void> {
  const who = getCloud().user?.id
  if (!who || getCloud().access?.state !== 'in') return patch({ meet: null })
  const m = await rpc<Meet>('iris_meet')
  if (getCloud().user?.id !== who) return
  patch({ meet: m })
  for (const g of m.guests) {
    if (welcomed.has(g.id)) continue
    welcomed.add(g.id)
    void rpc('iris_host', { p_id: g.id }).catch(() => {})
    if (!inApp || !getState().settings.pet) void host.notify(`${g.name} misafir gönderdi`, g.note).catch(() => {})
  }
}
const again = () => meet().catch((e) => console.error('meet', e))

/** Asks now and then whether someone came. Who has no friends is asked rarely. */
export function keepMeeting(): () => void {
  let [last, off] = [0, false]
  const look = () => {
    const m = getState().meet
    const gap = m?.friends.length || m?.asks.length ? 30_000 : 300_000
    if (off || (!inApp && document.hidden) || Date.now() - last < gap - 1000) return
    last = Date.now()
    void again()
  }
  look()
  const t = setInterval(look, 15_000)
  return () => { off = true; clearInterval(t) }
}

export async function reply(id: number, text: string): Promise<void> {
  const m = getState().meet
  if (m) patch({ meet: { ...m, guests: m.guests.filter((g) => g.id !== id) } })
  await rpc('iris_host', { p_id: id, p_reply: text }).finally(again)
}
/** Home and heard, or called back. */
export async function home(id: number): Promise<void> {
  const m = getState().meet
  if (m) patch({ meet: { ...m, away: m.away.filter((g) => g.id !== id) } })
  await rpc('iris_home', { p_id: id }).finally(again)
}
const WHY: Record<string, string> = { 'no-friend': 'Artık arkadaş değilsiniz.', away: 'Zaten misafirlikte. Önce dönsün.', tired: 'Bugün çok gezdi, yarın yine gider.' }
/** What stood in the way; nothing if it went. */
export async function visit(to: string, note: string): Promise<string | undefined> {
  const r = await rpc<string>('iris_visit', { p_to: to, p_note: note, p_wear: getState().life.wear })
  await again()
  return r === 'ok' ? undefined : WHY[r] ?? r
}

/** Guests and answers, at the top of the window. */
export function GuestBar() {
  const m = useIris((s) => s.meet)
  const [text, setText] = useState('')
  const [bad, setBad] = useState('')
  const g = m?.guests[0]
  const back = m?.away.find((a) => a.state === 'back')
  const run = (p: Promise<void>) => { setBad(''); p.then(() => setText(''), (e) => setBad(inWords(e))) }
  if (g) return (
    <form className="newsbar guestbar" onSubmit={(e) => { e.preventDefault(); run(reply(g.id, text.trim())) }}>
      <p role="status"><strong>{g.name} sana misafir gönderdi</strong>{g.note && <span>{g.note}</span>}{bad && <span>{bad}</span>}</p>
      <input value={text} maxLength={300} onChange={(e) => setText(e.target.value)} placeholder="Cevabın" aria-label={`${g.name} için cevap`} />
      <button>{text.trim() ? 'Gönder' : 'Cevapsız yolla'}</button>
    </form>
  )
  if (back) return (
    <div className="newsbar guestbar" role="status">
      <p><strong>Misafirlikten döndüm. {back.name} dedi ki:</strong><span>{back.reply || 'Bir cevap yok.'}</span>{bad && <span>{bad}</span>}</p>
      <button className="icon" aria-label="Kapat" onClick={() => run(home(back.id))}><X size={18} /></button>
    </div>
  )
  return null
}

export function Friends() {
  const m = useIris((s) => s.meet)
  const mine = useIris((s) => s.settings.name)
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [note, setNote] = useState('')
  const [to, setTo] = useState('')
  const [drop, setDrop] = useState('')
  const [say, setSay] = useState('')
  if (!gated || !m) return null
  const called = name.trim() || m.called || mine || 'Arkadaş'
  const act = (p: Promise<string | undefined | void>) => { setSay(''); p.then((t) => setSay(t ?? ''), (e) => setSay(inWords(e))) }
  const add = async () => {
    const r = await rpc<string>('iris_befriend', { p_code: code, p_called: called })
    await again()
    if (r === 'unknown') return 'Bu kodu bulamadım. Bir daha bak.'
    setCode('')
    return r === 'friends' ? 'Artık arkadaşsınız.' : 'İstek gönderildi. Kabul edince arkadaş olursunuz.'
  }
  const answer = (id: string, yes: boolean) => act(rpc('iris_friend', { p_id: id, p_yes: yes, p_called: called }).then(again))
  const out = m.away.find((a) => a.state !== 'back')
  return (
    <>
      <h2>Arkadaşlar</h2>
      <p className="none">Karakterin arkadaşının bilgisayarına misafirliğe gider, notunu götürür, cevabını getirir.</p>
      <div className="row"><span>Senin kodun: <b className="friend-code">{m.code}</b></span><button onClick={() => act(navigator.clipboard.writeText(m.code).then(() => 'Kopyalandı.'))}><Copy size={16} /> Kopyala</button></div>
      <form className="add" onSubmit={(e) => { e.preventDefault(); act(add()) }}>
        <input value={code} required maxLength={12} onChange={(e) => setCode(e.target.value)} placeholder="Arkadaşının kodu" aria-label="Arkadaşının kodu" />
        <input value={name} maxLength={30} onChange={(e) => setName(e.target.value)} placeholder={`Adın: ${m.called || mine || ''}`} aria-label="Arkadaşların seni hangi adla görsün" />
        <button className="primary">Ekle</button>
      </form>
      {out && <div className="row"><span>Karakterin misafirlikte: {out.name}</span><button onClick={() => act(home(out.id))}>Geri çağır</button></div>}
      <ul className="rows">
        {m.asks.map((a) => <li key={a.id}><span>{a.name}<small>Arkadaş olmak istiyor</small></span><button className="primary" onClick={() => answer(a.id, true)}>Kabul et</button><button onClick={() => answer(a.id, false)}>Hayır</button></li>)}
        {m.friends.map((f) => (
          <li key={f.id}>
            <span>{f.name}{f.here && <small>Şu an burada</small>}</span>
            <button disabled={!!m.away.length} onClick={() => setTo(to === f.id ? '' : f.id)}>Misafirliğe yolla</button>
            {drop === f.id ? <button className="danger" onBlur={() => setDrop('')} onClick={() => answer(f.id, false)}>Emin misin?</button> : <button className="icon" aria-label={`Arkadaşlıktan çıkar: ${f.name}`} onClick={() => setDrop(f.id)}><Trash2 size={16} /></button>}
          </li>
        ))}
      </ul>
      {m.friends.some((f) => f.id === to) && !m.away.length && (
        <form className="add" onSubmit={(e) => { e.preventDefault(); act(visit(to, note.trim()).then((bad) => { if (!bad) { setTo(''); setNote('') } return bad ?? 'Yola çıktı.' })) }}>
          <input autoFocus value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder={`${m.friends.find((f) => f.id === to)!.name} için notun`} aria-label="Not" />
          <button className="primary">Yolla</button>
        </form>
      )}
      {say && <p role="status">{say}</p>}
    </>
  )
}
