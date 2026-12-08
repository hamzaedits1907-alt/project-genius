import { Download, Maximize2, Minimize2, RotateCcw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { host, inApp, onWeb } from '../host'
import { patch } from '../store'
import { alone, appUrl, BOX, isSite, pageOf } from './builder'

/** A small app in the conversation. It runs in a box: no network, no access to Iris, only these four messages. */
export function MiniApp({ id, title }: { id: string; title: string }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [html, setHtml] = useState<string | null>()
  const [height, setHeight] = useState(320)
  const [full, setFull] = useState(false)
  const [error, setError] = useState('')
  const [run, setRun] = useState(0)
  useEffect(() => { void host.load(id).then(setHtml, () => setHtml(null)) }, [id])
  useEffect(() => {
    const hear = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow) return
      const m = e.data?.iris
      if (!m) return
      if (m.ready) void host.load(`state-${id}`).then((s) => frame.current?.contentWindow?.postMessage({ irisState: s ? JSON.parse(s) : null }, '*')).catch(() => {})
      if (m.site) setHeight(640)
      if (Number.isFinite(m.height)) setHeight(Math.min(Math.max(m.height, 120), 1100))
      if (typeof m.error === 'string') setError(m.error.slice(0, 300))
      // Only into the message box: the person sends it, not the app.
      if (typeof m.say === 'string') { setFull(false); patch({ draft: m.say.slice(0, 1000) }) }
      if (m.save) { const s = JSON.stringify(m.save); if (s.length < 200_000) void host.save(`state-${id}`, s).catch(() => {}) }
    }
    addEventListener('message', hear)
    return () => removeEventListener('message', hear)
  }, [id])
  useEffect(() => {
    if (!full) return
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setFull(false) }
    addEventListener('keydown', esc)
    return () => removeEventListener('keydown', esc)
  }, [full])
  if (html === null) return <p className="did">Bu uygulama artık yok.</p>
  return (
    <figure className={full ? 'visual mini full' : 'visual mini'}>
      <figcaption>
        <span>{title}</span>
        {html && isSite(html) && <button className="icon" aria-label="İndir" title="Siteyi indir" onClick={() => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([alone(html, title)], { type: 'text/html' })); a.download = `${title.replace(/[^\p{L}\p{N} ]/gu, '').trim() || 'site'}.html`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000) }}><Download size={16} /></button>}
        <button className="icon" aria-label="Baştan başlat" title="Baştan başlat" onClick={() => { setError(''); setRun(run + 1) }}><RotateCcw size={16} /></button>
        <button className="icon" aria-label={full ? 'Küçült' : 'Büyüt'} title={full ? 'Küçült' : 'Büyüt'} onClick={() => setFull(!full)}>{full ? <Minimize2 size={16} /> : <Maximize2 size={16} />}</button>
      </figcaption>
      {html && <iframe key={run} ref={frame} title={title} sandbox="allow-scripts" style={full ? undefined : { height }} {...(inApp ? { src: appUrl(id) } : onWeb ? { src: BOX, onLoad: (e) => e.currentTarget.contentWindow?.postMessage({ irisPage: pageOf(html) }, '*') } : { srcDoc: pageOf(html) })} />}
      {error && <div className="mini-error"><span>Uygulamada bir hata çıktı.</span><button onClick={() => patch({ draft: `“${title}” uygulamasında şu hata çıktı, düzelt: ${error}` })}>Düzelttir</button></div>}
    </figure>
  )
}
