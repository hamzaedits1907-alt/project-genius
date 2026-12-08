import { useEffect, useState, type FormEvent } from 'react'
import { send } from './agent'
import { Aperture } from './Aperture'
import { host } from './host'
import { saveSettings, useIris } from './store'

type Which = 'mail' | 'calendar'

export function SourceSwitch({ which }: { which: Which }) {
  const now = useIris((s) => s.settings[which])
  return (
    <div className="switch" role="group" aria-label={which === 'mail' ? 'Hangi posta' : 'Hangi takvim'}>
      {(['iris', 'google'] as const).map((v) => <button key={v} aria-pressed={now === v} onClick={() => saveSettings({ [which]: v })}>{v === 'iris' ? 'Iris' : 'Google'}</button>)}
    </div>
  )
}

const Link = ({ to, children }: { to: string; children: string }) => <a href={to} onClick={(e) => { e.preventDefault(); void host.openUrl(to) }}>{children}</a>

export const clean = (e: unknown) => (e instanceof Error ? e.message : String(e))

// ---------------------------------------------------------------- Google

export function GoogleConnect({ onDone }: { onDone: () => void }) {
  const [client, setClient] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  useEffect(() => { void host.googleStatus().then((s) => setClient(s.client), () => setClient(false)) }, [])
  const attempt = async (work: () => Promise<void>) => {
    setBusy(true)
    setNote('')
    try {
      await work()
    } catch (e) {
      setNote(clean(e))
    }
    setBusy(false)
  }
  if (client === null) return null
  if (client)
    return (
      <div className="connect">
        <h2>Google hesabını bağla</h2>
        <p>Tarayıcın açılacak. Orada giriş yap, posta ve takvim kutularının ikisini de işaretle. Şifreni Iris görmez.</p>
        <button className="primary large" disabled={busy} onClick={() => void attempt(async () => { await host.googleConnect(); onDone() })}>{busy ? 'Tarayıcıda bekliyorum' : 'Google ile bağlan'}</button>
        {note && <p role="alert" className="bad">{note}</p>}
        <button className="quiet" onClick={() => setClient(false)}>Google dosyasını değiştir</button>
      </div>
    )
  return (
    <div className="connect">
      <h2>Google için bir kerelik kurulum</h2>
      <p>Google, Iris'i tanımak için bir dosya istiyor. Bunu bir kez yaparsın, ücretsizdir.</p>
      <ol>
        <li><Link to="https://console.cloud.google.com/projectcreate">Google Cloud'da bir proje aç</Link>, adına Iris yaz.</li>
        <li><Link to="https://console.cloud.google.com/apis/library/calendar-json.googleapis.com">Google Calendar API</Link> sayfasında Etkinleştir'e bas.</li>
        <li><Link to="https://console.cloud.google.com/auth/overview">Uygulama bilgilerini doldur</Link>: ad Iris, kitle Harici (External).</li>
        <li><Link to="https://console.cloud.google.com/auth/audience">Kitle sayfasında</Link> test kullanıcılarına bağlayacağın Gmail adresini ekle. Kurulumu başka bir Google hesabınla da yapabilirsin.</li>
        <li><Link to="https://console.cloud.google.com/auth/clients/create">İstemci oluştur</Link>: tür Masaüstü uygulaması. Çıkan JSON dosyasını indir.</li>
      </ol>
      <button className="primary large" disabled={busy} onClick={() => void attempt(async () => { if (await host.googleSetup()) setClient(true) })}>Dosyayı seç</button>
      {note && <p role="alert" className="bad">{note}</p>}
    </div>
  )
}

// ---------------------------------------------------------------- Iris mail: an address they already have

type Preset = { imap: string; smtp: string; smtpPort: number; help?: string; url?: string }
const APP = 'Normal şifren değil, uygulama şifresi gerekir.'

export function preset(email: string): Preset | 'microsoft' | null {
  const domain = email.split('@')[1]?.toLowerCase().trim()
  if (!domain?.includes('.')) return null
  const is = (...names: string[]) => names.some((n) => domain === n || (n.endsWith('.') && domain.startsWith(n)))
  if (is('outlook.', 'hotmail.', 'live.', 'msn.com')) return 'microsoft'
  if (is('gmail.com', 'googlemail.com')) return { imap: 'imap.gmail.com', smtp: 'smtp.gmail.com', smtpPort: 465, help: APP, url: 'https://myaccount.google.com/apppasswords' }
  if (domain === 'gmx.com') return { imap: 'imap.gmx.com', smtp: 'mail.gmx.com', smtpPort: 587, help: 'GMX ayarlarında POP3 ve IMAP erişimini aç.' }
  if (is('gmx.')) return { imap: 'imap.gmx.net', smtp: 'mail.gmx.net', smtpPort: 587, help: 'GMX ayarlarında POP3 ve IMAP erişimini aç.' }
  if (domain === 'web.de') return { imap: 'imap.web.de', smtp: 'smtp.web.de', smtpPort: 587, help: 'WEB.DE ayarlarında POP3 ve IMAP erişimini aç.' }
  if (is('icloud.com', 'me.com', 'mac.com')) return { imap: 'imap.mail.me.com', smtp: 'smtp.mail.me.com', smtpPort: 587, help: APP, url: 'https://account.apple.com' }
  if (is('yahoo.', 'ymail.com')) return { imap: 'imap.mail.yahoo.com', smtp: 'smtp.mail.yahoo.com', smtpPort: 465, help: APP, url: 'https://login.yahoo.com/account/security' }
  if (is('yandex.')) return { imap: 'imap.yandex.com', smtp: 'smtp.yandex.com', smtpPort: 465, help: APP, url: 'https://id.yandex.com/security/app-passwords' }
  return { imap: `imap.${domain}`, smtp: `smtp.${domain}`, smtpPort: 465, help: 'Bağlanmazsa sunucu adreslerini sağlayıcının sitesinden kontrol et.' }
}

export function MailConnect({ onDone }: { onDone: () => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [server, setServer] = useState<Preset | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const found = preset(email)
  const p = server ?? (found === 'microsoft' ? null : found)
  const go = async (e: FormEvent) => {
    e.preventDefault()
    if (!p) return
    setBusy(true)
    setNote('')
    try {
      await host.mailConnect({ email: email.trim(), password, imap: p.imap.trim(), smtp: p.smtp.trim(), smtpPort: p.smtpPort })
      onDone()
    } catch (x) {
      setNote(clean(x))
      setBusy(false)
    }
  }
  return (
    <form className="connect form" onSubmit={(e) => void go(e)}>
      <h2>E-posta adresini bağla</h2>
      <p>GMX, iCloud, Yahoo ya da başka bir adresin olabilir. Şifren Windows'un şifre kasasında durur.</p>
      <label>Adres<input type="email" required autoComplete="off" value={email} onChange={(e) => { setEmail(e.target.value); setServer(null) }} /></label>
      {found === 'microsoft' ? (
        <p role="alert" className="bad">Outlook ve Hotmail, uygulamaların şifreyle girmesine izin vermiyor. Başka bir adres dene.</p>
      ) : (
        <>
          {p?.imap === 'imap.gmail.com' && (
            <div className="field">
              <p>Google izin vermiyorsa bağlamadan da olur: Gmail'ini tarayıcıda aç, Iris ekranından okusun.</p>
              <div className="row">
                <button type="button" className="primary" onClick={() => void host.openUrl('https://mail.google.com')}>1. Gmail'i aç</button>
                <button type="button" onClick={() => void send(null, 'Ekranımda Gmail açık. Ekrana bak, gelen e-postaları kısaca özetle ve önemli olanı söyle.')}>2. Iris okusun</button>
              </div>
            </div>
          )}
          <label>{p?.imap === 'imap.gmail.com' ? 'Ya da uygulama şifresi' : 'Şifre'}<input type="password" required autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} />{p?.help && <small>{p.help} {p.url && <Link to={p.url}>Buradan al</Link>}</small>}</label>
          {p && (
            <details>
              <summary>Sunucu ayarları</summary>
              <div className="servers">
                <label>Gelen (IMAP, 993)<input value={p.imap} onChange={(e) => setServer({ ...p, imap: e.target.value })} /></label>
                <label>Giden (SMTP)<input value={p.smtp} onChange={(e) => setServer({ ...p, smtp: e.target.value })} /></label>
                <label>Giden kapısı<select value={p.smtpPort} onChange={(e) => setServer({ ...p, smtpPort: +e.target.value })}><option>465</option><option>587</option></select></label>
              </div>
            </details>
          )}
        </>
      )}
      {note && <p role="alert" className="bad">{note}</p>}
      <button className="primary large" disabled={busy || !p || !password}>{busy ? <><Aperture size={18} busy /> Bağlanıyor</> : 'Bağla'}</button>
    </form>
  )
}
