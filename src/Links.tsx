// Apps they use: signed in once, in Iris's own browser, and from then on Iris can work there for them.
import { Check, Plus } from 'lucide-react'
import { useState } from 'react'
import { host } from './host'
import { saveSettings, useIris } from './store'

const APPS: [string, string][] = [
  ['Discord', 'https://discord.com/app'], ['WhatsApp', 'https://web.whatsapp.com'], ['Instagram', 'https://www.instagram.com'], ['Spotify', 'https://open.spotify.com'], ['YouTube', 'https://www.youtube.com'],
  ['Google Drive', 'https://drive.google.com'], ['Google Classroom', 'https://classroom.google.com'], ['Notion', 'https://www.notion.so'], ['Trello', 'https://trello.com'], ['GitHub', 'https://github.com'], ['Reddit', 'https://www.reddit.com'], ['EBA', 'https://www.eba.gov.tr'],
]

/** What a person types as an address. Only real web addresses. */
export function addressOf(text: string): string | null {
  try {
    const u = new URL(/^https?:\/\//i.test(text.trim()) ? text.trim() : `https://${text.trim()}`)
    return u.hostname.includes('.') && !u.username && !u.password ? `https://${u.hostname}${u.pathname === '/' ? '' : u.pathname}` : null
  } catch { return null }
}

export function Links() {
  const links = useIris((s) => s.settings.links) ?? []
  const [open, setOpen] = useState<[string, string] | null>(null)
  const [note, setNote] = useState('')
  const has = (url: string) => links.some((l) => l.endsWith(` ${url}`))
  const all = [...APPS, ...links.map((l): [string, string] => [l.slice(0, l.lastIndexOf(' ')), l.slice(l.lastIndexOf(' ') + 1)]).filter(([, u]) => !APPS.some((a) => a[1] === u))]
  const start = async (name: string, url: string) => {
    setNote('')
    try { await host.browserOpen(url); await host.browserShow(true); setOpen([name, url]) } catch (e) { setNote(`Açamadım: ${e}`) }
  }
  return (
    <>
      <h2>Uygulamalar</h2>
      <p className="lead">Bir uygulamaya bas, açılan pencerede bir kez giriş yap. Sonra “Discord'dan Ali'ye yaz” ya da “Drive'daki ödevimi bul” dersin, gerisini Iris yapar. Şifreni Iris görmez.</p>
      <div className="links">{all.map(([name, url]) => (
        <button type="button" key={url} aria-pressed={has(url)} onClick={() => (has(url) ? setOpen([name, url]) : void start(name, url))}>{has(url) ? <Check size={16} /> : <Plus size={16} />}{name}</button>
      ))}</div>
      {open && (
        <div className="field links-ask" role="status"><span>{open[0]}: {has(open[1]) ? 'bağlı' : 'giriş yaptın mı?'}</span>
          <div className="row">
            {has(open[1])
              ? <><button type="button" onClick={() => void start(...open)}>Pencereyi aç</button><button type="button" className="quiet" onClick={() => { saveSettings({ links: links.filter((l) => !l.endsWith(` ${open[1]}`)) }); setOpen(null) }}>Bağlantıyı kaldır</button></>
              : <><button type="button" className="primary" onClick={() => { saveSettings({ links: [...links, `${open[0]} ${open[1]}`] }); void host.browserShow(false).catch(() => {}); setOpen(null) }}>Evet, bağla</button><button type="button" className="quiet" onClick={() => setOpen(null)}>Vazgeç</button></>}
          </div>
        </div>
      )}
      <form className="add" onSubmit={(e) => { e.preventDefault(); const f = e.currentTarget; const url = addressOf(String(new FormData(f).get('url'))); if (!url) return setNote('Bu bir site adresi gibi görünmüyor.'); f.reset(); void start(new URL(url).hostname.replace(/^www\./, ''), url) }}>
        <input name="url" placeholder="Başka bir site, mesela okulum.com" aria-label="Başka bir site" /><button>Bağla</button>
      </form>
      {note && <small role="alert">{note}</small>}
    </>
  )
}
