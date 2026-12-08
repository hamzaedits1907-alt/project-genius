// Getting to know each other: what Iris may do on its own. The same choices stand in the settings.
import { ArrowLeft } from 'lucide-react'
import { lazy, Suspense, useEffect, useState, type FormEvent } from 'react'
import { Title } from './Chat'
import { cut } from './cut'
import { drive } from './drive'
import { host, onWeb } from './host'
import { newTopic } from './phone'
import { goOn } from './work'
import { getState, MAIN, saveSettings, setMessages, useIris, type Own, type Rule } from './store'

const Orb = lazy(() => import('./Orb'))

const LOOKS: [Own['look'], string][] = [['kor', 'Kor'], ['altin', 'Altın'], ['gul', 'Gül'], ['buz', 'Buz']]
const OFTEN: [number, string, string][] = [[1, 'Sessiz', 'Günde bir kez'], [3, 'Dengeli', 'Günde üç kez'], [6, 'Konuşkan', 'Günde altı kez']]
const RULES: [keyof Own['rules'], string, string, Rule[]][] = [
  ['browser', 'Sitelerde tıklayıp yazmak', 'Almadan, göndermeden, silmeden önce her zaman sorar.', ['allow', 'ask', 'block']],
  ['mail', 'E-posta göndermek', 'Her mektubu önce sana gösterir.', ['ask', 'block']],
  ['calendar', 'Takvime eklemek', 'Silmeden önce her zaman sorar.', ['allow', 'ask', 'block']],
  ['programs', 'Bilgisayardaki programları kullanmak', 'Tarayıcı, komut satırı ve Windows ayarlarına hiç dokunmaz.', ['ask', 'block']],
  ['documents', 'Belge kaydetmek', 'Belgeler klasöründe, Iris klasörüne.', ['allow', 'ask', 'block']],
]
const WORDS: Record<Rule, string> = { allow: 'Yapsın', ask: 'Sorsun', block: 'Yapmasın' }

function Look() {
  const look = useIris((s) => s.settings.look)
  return <div className="looks" role="radiogroup" aria-label="Rengi">{LOOKS.map(([id, name]) => <button type="button" key={id} role="radio" aria-checked={look === id} className={id} onClick={() => saveSettings({ look: id })}><i />{name}</button>)}</div>
}
function Often() {
  const n = useIris((s) => s.settings.perDay)
  return <div className="choices" role="radiogroup" aria-label="Ne sıklıkta yazsın">{OFTEN.map(([v, name, note]) => <button type="button" key={v} role="radio" aria-checked={n === v} onClick={() => saveSettings({ perDay: v })}><strong>{name}</strong><span>{note}</span></button>)}</div>
}
function Quiet() {
  const { quietFrom, quietTo } = useIris((s) => s.settings)
  // An emptied field would be no time at all.
  const set = (k: 'quietFrom' | 'quietTo') => (e: { target: HTMLInputElement }) => { if (e.target.value) saveSettings({ [k]: e.target.value }) }
  return <div className="quiet-hours"><label>Sessiz saatler<input type="time" value={quietFrom} onChange={set('quietFrom')} aria-label="Başlangıç" /></label><span>ile</span><input type="time" value={quietTo} onChange={set('quietTo')} aria-label="Bitiş" /><span>arası</span></div>
}
function Rules() {
  const rules = useIris((s) => s.settings.rules)
  return (
    <div className="rules">
      {RULES.filter(([k]) => !onWeb || k === 'calendar' || k === 'documents').map(([k, name, note, may]) => (
        <div key={k} role="radiogroup" aria-label={name}><span><strong>{name}</strong><small>{note}</small></span><div className="seg">{may.map((r) => <button type="button" key={r} role="radio" aria-checked={(rules[k] ?? 'ask') === r} onClick={() => saveSettings({ rules: { ...rules, [k]: r } })}>{WORDS[r]}</button>)}</div></div>
      ))}
    </div>
  )
}

const hello = (nick: string, name: string) => `${name ? `Memnun oldum, ${name}. ` : ''}Ben ${nick || 'Iris'}. Uzun sürecek işleri bana bırak: sen başka şeyle uğraşırken araştırır, hazırlar, bitince buraya yazarım. Önemli bir adımdan önce hep sana sorarım. Sağda ne yaptığımı görür, istediğin an durdurursun.\n\nİlk iş ne olsun?`

export function Meet() {
  const nick = useIris((s) => s.settings.nick)
  const name = useIris((s) => s.settings.name)
  const [step, setStep] = useState(0)
  // It moves a little with every answer.
  useEffect(() => {
    Object.assign(drive, { mode: 'talk', level: 0.7, low: 0.7, high: 0.4 })
    const t = setTimeout(() => Object.assign(drive, { mode: 'listen', level: 0, low: 0, high: 0 }), 260)
    return () => clearTimeout(t)
  }, [step])
  const next = (e: FormEvent) => {
    e.preventDefault()
    if (step < 3) return setStep(step + 1)
    cut(() => { saveSettings({ met: true, rail: true, nick: nick.trim() }); goOn(); setMessages(MAIN, [...(getState().messages[MAIN] ?? []), { role: 'assistant', content: hello(nick.trim(), name) }]) })
  }
  return (
    <div className="meet">
      <Suspense><Orb /></Suspense>
      <form onSubmit={next} key={step}>
        {step === 0 && (
          <>
            <Title text="Artık işi bana bırakabilirsin." />
            <ul className="can">
              <li><strong>Sen yokken çalışırım</strong>Araştırır, karşılaştırır, belge hazırlar, sitelerde iş görürüm.</li>
              <li><strong>Göz kulak olurum</strong>Fiyat düşünce ya da beklediğin şey olunca yazarım.</li>
              <li><strong>Son söz senin</strong>Önemli bir adımdan önce sorarım. İstediğin an durdurursun.</li>
            </ul>
          </>
        )}
        {step === 1 && <><Title text="Bana bir ad ver." /><input className="big" autoFocus maxLength={20} value={nick} onChange={(e) => saveSettings({ nick: e.target.value })} placeholder="Iris" aria-label="Iris'in adı" /><Look /></>}
        {step === 2 && <><Title text="Kendiliğimden ne sıklıkta yazayım?" /><Often /><Quiet /></>}
        {step === 3 && <><Title text="Neyi sormadan yapayım?" /><Rules /></>}
        <div className="row">
          {step > 0 && <button type="button" className="icon" aria-label="Geri" onClick={() => setStep(step - 1)}><ArrowLeft size={18} /></button>}
          <button className="primary large" autoFocus={step !== 1}>{step === 0 ? 'Tanışalım' : step === 3 ? 'Başla' : 'Devam'}</button>
          {step === 0 && <button type="button" className="quiet" onClick={() => cut(() => saveSettings({ met: true }))}>Sonra</button>}
        </div>
      </form>
    </div>
  )
}

function Phone() {
  const { phone, phoneYes } = useIris((s) => s.settings)
  const [note, setNote] = useState('')
  if (!phone)
    return <div className="field"><span>Telefonuna da haber versin</span><small>Ücretsiz ntfy uygulamasıyla çalışır, hesap gerekmez. Mesajlar ntfy.sh üzerinden geçer.</small><div className="row"><button type="button" onClick={() => saveSettings({ phone: newTopic() })}>Kur</button></div></div>
  const copy = () => void navigator.clipboard.writeText(phone).then(() => setNote('Kopyalandı.'))
  return (
    <div className="field phone">
      <span>Telefon</span>
      <ol>
        <li>Telefonuna App Store ya da Google Play'den <b>ntfy</b> uygulamasını kur.</li>
        <li>Uygulamada + tuşuna bas, “Konu” (topic) yerine bunu yaz ve abone ol: <code>{phone}</code> <button type="button" className="quiet" onClick={copy}>Kopyala</button></li>
        <li><button type="button" onClick={() => host.phoneSend(phone, 'Iris', 'Merhaba! Artık buradan da haber verebilirim.', []).then(() => setNote('Gönderdim. Telefonuna geldi mi?'), () => setNote('Gönderemedim. İnternetini kontrol et.'))}>Deneme mesajı gönder</button></li>
      </ol>
      <small>Bu kodu kimseyle paylaşma: bilen herkes mesajlarını görebilir. {note}</small>
      <label className="switch"><input type="checkbox" checked={phoneYes} onChange={(e) => saveSettings({ phoneYes: e.target.checked })} /><span>Telefondan onay verebileyim<small>Sorduğu şeyin tamamı (mesela göndereceği mesaj) ntfy.sh üzerinden geçer.</small></span></label>
      <div className="row"><button type="button" className="quiet" onClick={() => saveSettings({ phone: '', phoneYes: false })}>Telefonu kaldır</button></div>
    </div>
  )
}

export function OwnSettings() {
  const s = useIris((x) => x.settings)
  const [note, setNote] = useState('')
  const sites = Object.entries(s.sites)
  return (
    <>
      <h2>Kendi başına</h2>
      <label>Adı<input maxLength={20} value={s.nick} placeholder="Iris" onChange={(e) => saveSettings({ nick: e.target.value })} /></label>
      <Look />
      <Often />
      <Quiet />
      {!onWeb && <><label className="switch"><input type="checkbox" checked={s.mailWatch} onChange={(e) => saveSettings({ mailWatch: e.target.checked })} /><span>Postama da göz kulak olsun<small>Okunmamış mektupların başlığı ve ilk satırları seçtiğin yapay zekâya gider.</small></span></label>
      <Phone /></>}
      <h2>Neyi sormadan yapsın?</h2>
      <Rules />
      <label>Kuralların<textarea rows={3} value={s.wishes} onChange={(e) => saveSettings({ wishes: e.target.value })} placeholder="Mesela: okul saatlerinde yazma, fiyatları hep lira olarak ver" /></label>
      {sites.length > 0 && (
        <div className="field"><span>Siteler</span><ul className="rows">{sites.map(([site, r]) => (
          <li key={site}><span>{site}</span><button type="button" onClick={() => saveSettings({ sites: { ...s.sites, [site]: r === 'allow' ? 'block' : 'allow' } })}>{r === 'allow' ? 'İzinli' : 'Yasak'}</button><button type="button" className="quiet" onClick={() => { const { [site]: _gone, ...rest } = s.sites; saveSettings({ sites: rest }) }}>Unut</button></li>
        ))}</ul></div>
      )}
      {Object.keys(s.programs ?? {}).length > 0 && <div className="field"><span>Hep izin verdiğin programlar</span><ul className="rows">{Object.keys(s.programs!).map((x) => <li key={x}><span>{x}</span><button type="button" className="quiet" onClick={() => { const { [x]: _gone, ...rest } = s.programs!; saveSettings({ programs: rest }) }}>İzni kaldır</button></li>)}</ul></div>}
      <form className="add" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); const site = String(f.get('site')).trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*/, ''); if (site) saveSettings({ sites: { ...s.sites, [site]: 'block' } }); e.currentTarget.reset() }}>
        <input name="site" placeholder="Girmesini istemediğin site" aria-label="Girmesini istemediğin site" /><button>Yasakla</button>
      </form>
      {s.hush.length > 0 && <div className="field"><span>Yazmamasını istediğin şeyler</span><ul className="rows">{s.hush.map((h) => <li key={h}><span>{h}</span><button type="button" className="quiet" onClick={() => saveSettings({ hush: s.hush.filter((x) => x !== h) })}>Yine yazabilir</button></li>)}</ul></div>}
      <div className="row">{!onWeb && <button type="button" onClick={() => host.browserClear().then(() => setNote('Bütün sitelerden çıkıldı.'), () => setNote('Olmadı. Tarayıcı bir işte kullanılıyor olabilir.'))}>Iris'in tarayıcısını temizle</button>}<button type="button" onClick={() => cut(() => saveSettings({ met: false }))}>Yeniden tanış</button><small>{note}</small></div>
    </>
  )
}
