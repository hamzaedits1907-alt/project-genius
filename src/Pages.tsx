import { Check, Pencil, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { PROVIDERS, type ProviderId } from './ai'
import { Aperture } from './Aperture'
import { Title } from './Chat'
import { cut } from './cut'
import { AccountSettings } from './Account'
import { useCloud } from './cloud'
import { gated, host, inApp, onWeb } from './host'
import { Links } from './Links'
import { UpdateCheck } from './Update'
import { OwnSettings } from './Meet'
import { goOn, pause } from './work'
import { finishTask } from './life'
import { forget, KIND } from './memory'
import { getState, patch, saveJobs, saveMemory, saveSettings, saveTasks, useIris, type Memory } from './store'

const newId = () => crypto.randomUUID().slice(0, 6)

function Note({ m }: { m: Memory }) {
  const [edit, setEdit] = useState(false)
  const save = (text: string) => { setEdit(false); const { memory } = getState(); if (text.trim()) saveMemory(memory.map((x) => (x.id === m.id ? { ...x, text: text.trim() } : x))) }
  return (
    <li>
      {edit ? <input autoFocus defaultValue={m.text} aria-label="Notu düzelt" onBlur={(e) => save(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') save(e.currentTarget.value); if (e.key === 'Escape') setEdit(false) }} /> : <span>{m.text}<small>{new Date(m.at).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' })}</small></span>}
      <button className="icon" aria-label={`Düzelt: ${m.text}`} title="Düzelt" onClick={() => setEdit(!edit)}><Pencil size={16} /></button>
      <button className="icon" aria-label={`Unut: ${m.text}`} title="Unut" onClick={() => forget(m.id)}><Trash2 size={16} /></button>
    </li>
  )
}

export function MemoryPage() {
  const memory = useIris((s) => s.memory)
  const learns = useIris((s) => s.settings.learns)
  const [text, setText] = useState('')
  const [find, setFind] = useState('')
  const q = find.toLocaleLowerCase('tr')
  const list = [...memory].reverse().filter((m) => m.text.toLocaleLowerCase('tr').includes(q))
  const groups = [...Object.entries(KIND), ['', 'Diğer']].map(([k, name]) => [name, list.filter((m) => (m.kind ?? '') === k)] as const).filter((g) => g[1].length)
  return (
    <section className="page">
      <h1>Hafıza</h1>
      <p className="lead">Iris'in seninle ilgili aklında tuttukları. Bu bilgisayarda durur, konuşurken seçtiğin yapay zekâya gönderilir. Sildiğini bir daha kendiliğinden yazmaz.</p>
      <label className="switch"><input type="checkbox" checked={learns} onChange={(e) => saveSettings({ learns: e.target.checked })} /><span>Konuştukça kendiliğinden hatırlasın<small>Her konuşmadan sonra önemli şeyleri kendisi not eder.</small></span></label>
      <form className="add" onSubmit={(e) => { e.preventDefault(); if (text.trim()) saveMemory([...memory, { id: newId(), text: text.trim(), at: Date.now(), kind: 'sen' }]); setText('') }}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Bilmesini istediğin bir şey" aria-label="Bilmesini istediğin bir şey" />
        <button className="primary">Ekle</button>
      </form>
      {memory.length > 8 && <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Hafızada ara" aria-label="Hafızada ara" />}
      {groups.map(([name, notes]) => <div key={name}><h2>{name}</h2><ul className="rows">{notes.map((m) => <Note key={m.id} m={m} />)}</ul></div>)}
      {!memory.length && <p className="none">Henüz bir şey yok. Konuştukça seni tanıyacak.</p>}
      {find && !list.length && <p className="none">Böyle bir şey yok.</p>}
    </section>
  )
}

export function PlanPage() {
  const tasks = useIris((s) => s.tasks)
  const jobs = useIris((s) => s.jobs)
  const proactive = useIris((s) => s.settings.proactive)
  const [title, setTitle] = useState('')
  const [due, setDue] = useState('')
  const sorted = [...tasks].sort((a, b) => Number(!!a.done) - Number(!!b.done) || (a.due ?? '9').localeCompare(b.due ?? '9'))
  return (
    <section className="page">
      <h1>Plan</h1>
      <p className="lead">Saati gelince bildirim gelir.</p>
      <form className="add" onSubmit={(e) => { e.preventDefault(); if (!title.trim()) return; saveTasks([...tasks, { id: newId(), title: title.trim(), due: due ? new Date(due).toISOString() : undefined }]); setTitle(''); setDue('') }}>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Yapılacak iş" aria-label="Yapılacak iş" />
        <input type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} aria-label="Zaman" />
        <button className="primary">Ekle</button>
      </form>
      <ul className="rows">
        {sorted.map((t) => (
          <li key={t.id} className={t.done ? 'done' : ''}>
            <button className="tick" role="checkbox" aria-checked={!!t.done} aria-label={t.title} onClick={() => finishTask(t.id, !t.done)}>{t.done && <Check size={14} strokeWidth={3} />}</button>
            <span>{t.title}</span>
            {t.due && <time className={!t.done && new Date(t.due) < new Date() ? 'late' : ''}>{new Date(t.due).toLocaleString('tr-TR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}</time>}
            <button className="icon" aria-label={`Sil: ${t.title}`} onClick={() => saveTasks(tasks.filter((x) => x.id !== t.id))}><Trash2 size={16} /></button>
          </li>
        ))}
      </ul>
      {!tasks.length && <p className="none">Plan boş. “Cuma 15:00'te dişçi” yazman yeter.</p>}
      <h2>Iris'in kendi başına yapacakları</h2>
      {!proactive && <p className="none">Şu an duraklatıldı. <button className="quiet" onClick={goOn}>Devam etsin</button></p>}
      <ul className="rows">
        {[...jobs].sort((a, b) => a.at.localeCompare(b.at)).map((j) => (
          <li key={j.id}>
            <span>{j.id === 'sabah' ? 'Sabah özeti: takvim, plan ve bugün önemli olanlar' : j.id === 'aksam' ? 'Akşam özeti: günün nasıl geçti' : j.id === 'film' ? 'Haftanın filmi' : j.about}<small>{j.own ? 'Kendi fikri' : 'Sen istedin'}{j.repeat && `, ${{ daily: 'her gün', weekdays: 'hafta içi', weekly: 'her hafta' }[j.repeat]}`}</small></span>
            <time>{new Date(j.at).toLocaleString('tr-TR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}</time>
            <button className="icon" aria-label="Sil" onClick={() => saveJobs(jobs.filter((x) => x.id !== j.id))}><Trash2 size={16} /></button>
          </li>
        ))}
      </ul>
      {!jobs.length && <p className="none">Bir şey yok. “Her sabah 8'de haberleri yaz” diyebilirsin.</p>}
    </section>
  )
}

const Switch = ({ on, set, children, note }: { on: boolean; set: (v: boolean) => void; children: string; note?: string }) => (
  <label className="switch"><input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} /><span>{children}{note && <small>{note}</small>}</span></label>
)

const SEARCH = { id: 'tavily', name: 'Tavily', url: 'https://app.tavily.com' }
export function KeyField({ id }: { id: ProviderId | 'tavily' }) {
  const provider = [...PROVIDERS, SEARCH].find((p) => p.id === id)!
  const [has, setHas] = useState(false)
  const [value, setValue] = useState('')
  const [note, setNote] = useState('')
  useEffect(() => { setNote(''); void host.hasKey(id).then(setHas, () => setHas(false)) }, [id])
  const save = async (v: string) => {
    try {
      await host.setKey(id, v)
      setHas(await host.hasKey(id))
      setValue('')
      setNote(v ? 'Kaydedildi.' : 'Silindi.')
    } catch (e) {
      setNote(`Kaydedilemedi: ${e}`)
    }
  }
  return (
    <div className="field">
        <label htmlFor={`key-${id}`}>Anahtar</label>
        <div className="add">
          <input id={`key-${id}`} type="password" autoComplete="off" value={value} onChange={(e) => setValue(e.target.value)} placeholder={has ? 'Kayıtlı. Değiştirmek için yenisini yapıştır' : `${provider.name} anahtarını yapıştır`} />
          <button type="button" disabled={!value.trim()} onClick={() => void save(value)}>Kaydet</button>
          {has && <button type="button" onClick={() => void save('')}>Sil</button>}
        </div>
        <small>{note || onWeb ? 'Sadece bu tarayıcıda saklanır.' : 'Windows Kimlik Bilgisi Yöneticisi’nde saklanır.'} <a href={provider.url} onClick={(e) => { e.preventDefault(); void host.openUrl(provider.url) }}>Anahtar al</a></small>
      </div>
  )
}

function KeyForm() {
  const s = useIris((x) => x.settings)
  return (
    <>
      <label>Yapay zekâ
        <select value={s.provider} onChange={(e) => { const p = PROVIDERS.find((x) => x.id === e.target.value)!; saveSettings({ provider: p.id as ProviderId, model: p.models[0] }) }}>
          {PROVIDERS.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.note})</option>)}
        </select>
      </label>
      <KeyField id={s.provider} />
    </>
  )
}

/** Windows asks for the microphone once, while they are looking. */
async function listenForName(on: boolean) {
  if (on) try { (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach((t) => t.stop()) } catch { return patch({ wakeBad: 'izin yok ya da mikrofon bulunamadı.' }) }
  patch({ wakeBad: '' })
  saveSettings({ wake: on })
}

export function SettingsPage() {
  const wakeBad = useIris((x) => x.wakeBad)
  const shared = useCloud((c) => gated && c.access?.shared)
  const family = useCloud((c) => gated && !!c.access?.family)
  const daily = useCloud((c) => c.access?.daily)
  const used = useCloud((c) => c.access?.used)
  const s = useIris((x) => x.settings)
  const models = PROVIDERS.find((p) => p.id === s.provider)!.models
  return (
    <section className="page form">
      <h1>Ayarlar</h1>
      <label>Adın<input value={s.name} onChange={(e) => saveSettings({ name: e.target.value })} /></label>
      <label>Iris sana nasıl davransın?<textarea rows={3} value={s.style} onChange={(e) => saveSettings({ style: e.target.value })} placeholder="Mesela: kısa konuş, şaka yap, yanlış yaparsam söyle" /></label>
      {gated && <AccountSettings />}
      {!onWeb && <label>Ekranına bakması
        <select value={s.screen} onChange={(e) => saveSettings({ screen: e.target.value as typeof s.screen })}>
          <option value="ask">Her seferinde sorsun</option>
          <option value="always">Sormadan bakabilsin</option>
          <option value="off">Hiç bakmasın</option>
        </select>
      </label>}
      <h2>Asistanlık</h2>
      <Switch on={s.proactive} set={(on) => (on ? goOn() : pause())} note="Kapalıyken arka plandaki işler, takipler ve kendi mesajları durur.">Kendi başına çalışsın ve yazsın</Switch>
      {!onWeb && <><Switch on={s.background} set={(background) => saveSettings({ background })} note="Pencereyi kapatınca saatin yanında açık kalır.">Arka planda çalışsın</Switch>
      <Switch on={s.autostart} set={(autostart) => saveSettings({ autostart })}>Bilgisayar açılınca başlasın</Switch></>}
      <OwnSettings />
      {!onWeb && <><Links />
      <h2>Hep yanında</h2>
      <Switch on={s.island} set={(island) => saveSettings({ island })} note="Ekranın üstündeki siyah hap. Iris'in ne yaptığını, çalan şarkıyı ve haberleri gösterir.">Üstteki ada</Switch>
      <Switch on={s.pet} set={(pet) => saveSettings({ pet })} note="Masaüstünde gezer. Tıklayınca ekrandaki soruyu çözer, yol gösterir, seçtiğin yazıyı açıklar. Üstüne dosya bırakabilirsin.">Masaüstü karakteri</Switch>
      <Switch on={s.wake} set={(on) => void listenForName(on)} note="Adını Windows bu bilgisayarda dinler. Sen seslenene kadar ses hiçbir yere gitmez.">"Hey Iris" deyince uyansın</Switch>
      {wakeBad && <p className="none" role="alert">Mikrofonu dinleyemiyorum: {wakeBad}</p>}</>}
      <h2>Yapay zekâ</h2>
      {family && <p className="lead">Her şey hazır: yapay zekân senin için ayarlandı, bir şey yapmana gerek yok.</p>}
      {shared && !family && <p className="lead">Anahtarın yoksa da olur: günde {daily} adımlık ücretsiz hakkın var, bugün {used} tanesini kullandın. Kendi anahtarınla sınır kalkar.</p>}
      {!family && <><KeyForm />
      <label>Model<input list="models" value={s.model} onChange={(e) => saveSettings({ model: e.target.value })} /></label>
      <datalist id="models">{models.map((m) => <option key={m} value={m} />)}</datalist></>}
      <h2>İnternette arama</h2>
      <p className="lead">Anahtarsız da arar. Ama çok arayınca ücretsiz arama bir süre kapanıyor. Tavily'nin ücretsiz anahtarı bunu çözer; aramaların Tavily'ye gider.</p>
      <KeyField id="tavily" />
      {!onWeb && <><h2>Ses</h2>
      <p className="lead">Sesi Google Gemini yapar, düşünmeyi yukarıda seçtiğin yapay zekâ. Konuşurken sesin Google'a gider. Google bunu 18 yaş altına izin vermiyor.</p>
      <KeyField id="gemini" />
      <label>Iris'in sesi
        <select value={s.voice} onChange={(e) => saveSettings({ voice: e.target.value })}>
          {[['Kore', 'Kadın, net'], ['Aoede', 'Kadın, sıcak'], ['Leda', 'Kadın, genç'], ['Puck', 'Erkek, neşeli'], ['Charon', 'Erkek, sakin'], ['Orus', 'Erkek, tok']].map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </select>
      </label>
      <h2>Kısayollar</h2>
      <dl className="keys">
        <dt><kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>Boşluk</kbd></dt><dd>Hızlı sor</dd>
        <dt><kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>X</kbd></dt><dd>Ekrandaki çizimi sil</dd>
      </dl></>}
      {inApp && <><h2>Sürüm</h2><UpdateCheck /></>}
    </section>
  )
}

export function FirstRun() {
  const s = useIris((x) => x.settings)
  const [name, setName] = useState(s.name)
  const [ready, setReady] = useState<boolean | null>(null)
  const shared = useCloud((c) => gated && !!(c.access?.shared || c.access?.family))
  useEffect(() => {
    const check = () => void host.hasKey(s.provider).then(setReady, () => setReady(false))
    check()
    const t = setInterval(check, 1500)
    return () => clearInterval(t)
  }, [s.provider])
  return (
    <div className="welcome">
      <div className="welcome-mark"><Aperture size={560} open={name ? 0.8 : 0.25} /></div>
      <form className="welcome-text form" onSubmit={(e) => { e.preventDefault(); cut(() => saveSettings({ name: name.trim(), ready: true })) }}>
        <Title text="Ben Iris. Sana ne diyeyim?" />
        <input className="big" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Adın" aria-label="Adın" />
        {ready === false && !shared && <KeyForm />}
        <button className="primary large" disabled={!name.trim() || !(ready || shared)}>Başlayalım</button>
      </form>
    </div>
  )
}
