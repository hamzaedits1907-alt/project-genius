// The door: an account first, and until the owner lets someone in it stays locked.
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Aperture } from './Aperture'
import { App } from './App'
import { Title } from './Chat'
import { tellError, fromLink, hello, inWords, newPassword, older, recover, rpc, signIn, signOut, signUp, useCloud } from './cloud'
import { host, inApp, setSpace } from './host'
import { beginSync } from './sync'
import { UpdateBar } from './Update'

export const Door = ({ open = 0.2, children }: { open?: number; children: ReactNode }) => (
  <div className="welcome door">
    <div className="welcome-mark"><Aperture size={560} open={open} /></div>
    <div className="welcome-text form">{children}</div>
    {inApp && <UpdateBar />}
  </div>
)

/** Runs something, shows that it runs, and says what went wrong. */
function useTry() {
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const run = (work: () => Promise<string | void>) => (e?: FormEvent) => {
    e?.preventDefault()
    setBusy(true)
    setNote('')
    work().then((t) => setNote(t ?? ''), (x) => setNote(inWords(x))).finally(() => setBusy(false))
  }
  return { busy, note, run }
}

export function SignIn() {
  const [mode, setMode] = useState<'in' | 'new' | 'lost'>('in')
  const [email, setEmail] = useState('')
  const [pass, setPass] = useState('')
  const { busy, note, run } = useTry()
  const go = run(async () => {
    const m = email.trim()
    if (mode === 'lost') { await recover(m); return 'Bu adreste bir hesap varsa yeni şifre bağlantısı yolda. Gelen kutunu ve gereksiz klasörünü kontrol et.' }
    if (mode === 'new') return (await signUp(m, pass)) ? undefined : 'E-postana bir bağlantı gönderdik. Ona tıkla, sonra buradan giriş yap.'
    await signIn(m, pass)
  })
  return (
    <Door open={0.2 + Math.min(email.length + pass.length, 40) * 0.015}>
      <Title text={{ in: 'Tekrar hoş geldin.', new: 'Tanışalım.', lost: 'Yeni bir şifre alalım.' }[mode]} />
      <form className="form" onSubmit={go} key={mode}>
        <label>E-posta<input type="email" autoComplete="username" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        {mode !== 'lost' && <label>Şifre<input type="password" autoComplete={mode === 'new' ? 'new-password' : 'current-password'} required minLength={mode === 'new' ? 8 : 1} value={pass} onChange={(e) => setPass(e.target.value)} />{mode === 'new' && <small>En az 8 harf. Başka yerde kullanmadığın bir şifre seç.</small>}</label>}
        {note && <p role="alert" className="door-note">{note}</p>}
        <button className="primary large" disabled={busy}>{busy ? 'Bir saniye' : { in: 'Giriş yap', new: 'Hesap aç', lost: 'Bağlantı gönder' }[mode]}</button>
      </form>
      <div className="row door-more">
        {mode !== 'in' && <button className="quiet" onClick={() => setMode('in')}>Hesabım var</button>}
        {mode !== 'new' && <button className="quiet" onClick={() => setMode('new')}>Hesabım yok</button>}
        {mode === 'in' && <button className="quiet" onClick={() => setMode('lost')}>Şifremi unuttum</button>}
      </div>
      {mode === 'new' && <small>13 yaşından büyük olmalısın. Konuşmaların ve hafızan, cihazların arasında aynı kalsın diye hesabında da saklanır.</small>}
    </Door>
  )
}

function NewPassword() {
  const [pass, setPass] = useState('')
  const { busy, note, run } = useTry()
  return (
    <Door>
      <Title text="Yeni şifren ne olsun?" />
      <form className="form" onSubmit={run(() => newPassword(pass))}>
        <label>Yeni şifre<input type="password" autoComplete="new-password" required minLength={8} autoFocus value={pass} onChange={(e) => setPass(e.target.value)} /></label>
        {note && <p role="alert" className="door-note">{note}</p>}
        <button className="primary large" disabled={busy}>Kaydet</button>
      </form>
    </Door>
  )
}

export const SignedInAs = () => { const email = useCloud((c) => c.user?.email); return <p className="door-who">{email} <button className="quiet" onClick={signOut}>Çıkış yap</button></p> }

function Waiting() {
  const a = useCloud((c) => c.access)!
  const [code, setCode] = useState('')
  const [wish, setWish] = useState(a.wish)
  const enter = useTry()
  const ask = useTry()
  return (
    <Door open={0.25 + code.length * 0.04}>
      <Title text="Kapı henüz kapalı." />
      <p className="lead">{a.message || 'Iris şu an alfa sürümünde, herkese açık değil. Hesabın hazır; onaylanınca bu ekran kendiliğinden açılır.'}</p>
      <form className="form" onSubmit={enter.run(async () => { if (!(await rpc('iris_enter', { p_code: code }))) return 'Bu kod geçerli değil.'; await hello(inApp) })}>
        <label>Davet kodun var mı?<span className="add"><input value={code} maxLength={20} autoComplete="off" spellCheck={false} className="code" onChange={(e) => setCode(e.target.value.toUpperCase())} /><button className="primary" disabled={enter.busy || code.trim().length < 6}>Aç</button></span></label>
        {enter.note && <p role="alert" className="door-note">{enter.note}</p>}
      </form>
      <form className="form" onSubmit={ask.run(async () => { await rpc('iris_wish', { p_text: wish }); return 'Not iletildi.' })}>
        <label>Kısa bir not bırak<span className="add"><input value={wish} maxLength={300} placeholder="Adın, beni nereden tanıdığın" onChange={(e) => setWish(e.target.value)} /><button disabled={ask.busy || !wish.trim()}>Gönder</button></span></label>
        {ask.note && <p role="status" className="door-note ok">{ask.note}</p>}
      </form>
      <SignedInAs />
    </Door>
  )
}

/** Whose things these are, and what the other devices have; then Iris begins. */
function Inside() {
  const user = useCloud((c) => c.user)!
  const [ready, setReady] = useState(false)
  const [bad, setBad] = useState('')
  useEffect(() => {
    void (async () => {
      setSpace('')
      const mine = `u${user.id.slice(0, 8)}-`
      if (!inApp) setSpace(mine)
      else {
        // The first account on this computer gets what is already here.
        const owner = await host.quiet.load('account')
        if (owner === null) await host.quiet.save('account', user.id)
        else if (owner !== user.id) setSpace(mine)
      }
      await beginSync().catch(() => {})
      setReady(true)
    })().catch((e) => { tellError(e); setBad(inWords(e)) })
  }, [])
  if (bad) return <Door><Title text="Açılamadı." /><p className="lead">{bad}</p><div className="row"><button className="primary" onClick={() => location.reload()}>Tekrar dene</button></div><SignedInAs /></Door>
  return ready ? <App /> : <div className="door-wait" role="status" aria-label="Iris hazırlanıyor"><Aperture size={72} busy /></div>
}

export function Gate() {
  const user = useCloud((c) => c.user)
  const access = useCloud((c) => c.access)
  const renewing = useCloud((c) => c.renewing)
  const [note, setNote] = useState('')
  const [first] = useState(user?.id)
  useEffect(() => { void fromLink() }, [])
  // Someone else signed in: everything of the one before goes out of memory.
  useEffect(() => { if (first && !user) location.reload() }, [user])
  const shut = access?.state !== 'in'
  useEffect(() => {
    if (!user) return
    let last = 0
    const ask = () => { last = Date.now(); hello(inApp).then(() => setNote(''), (e) => setNote(inWords(e))) }
    ask()
    const t = setInterval(ask, shut ? 20_000 : 600_000)
    const focus = () => { if (Date.now() - last > 120_000) ask() }
    addEventListener('focus', focus)
    return () => { clearInterval(t); removeEventListener('focus', focus) }
  }, [user?.id, shut])
  if (!user) return <SignIn />
  if (renewing) return <NewPassword />
  if (!access) return note ? <Door><Title text="Ulaşamadım." /><p className="lead">{note}</p><div className="row"><button className="primary" onClick={() => location.reload()}>Tekrar dene</button></div><SignedInAs /></Door> : <div className="door-wait"><Aperture size={72} busy /></div>
  if (inApp && access.minVersion && older(__VERSION__, access.minVersion)) return <Door><Title text="Yeni bir Iris var." /><p className="lead">Bu sürüm artık çalışmıyor. Aşağıdan güncelle, bir dakika sürmez.</p></Door>
  if (access.state === 'in') return <Inside key={user.id} />
  if (access.state === 'waiting') return <Waiting />
  return <Door open={0.05}><Title text={access.state === 'blocked' ? 'Bu hesap kapatıldı.' : 'Iris kısa bir mola verdi.'} /><p className="lead">{access.state === 'blocked' ? 'Bir yanlışlık olduğunu düşünüyorsan Iris’i sana veren kişiye yaz.' : access.message || 'Birazdan tekrar buradayız.'}</p><SignedInAs /></Door>
}
