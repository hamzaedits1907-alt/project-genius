import { useEffect, useState } from 'react'
import { host, inApp } from './host'

const EVERY = 4 * 3600_000

/** Looks for a newer Iris now and then, and offers it. */
export function UpdateBar() {
  const [version, setVersion] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [bad, setBad] = useState(false)
  useEffect(() => {
    if (!inApp) return
    const look = () => void host.updateCheck().then(setVersion, () => {})
    look()
    const t = setInterval(look, EVERY)
    return () => clearInterval(t)
  }, [])
  if (!version) return null
  const go = () => { setBusy(true); setBad(false); host.updateInstall().catch(() => { setBad(true); setBusy(false) }) }
  return (
    <div className="update" role="status">
      <span>{bad ? 'Güncellenemedi. İnternetini kontrol et.' : busy ? 'İndiriyorum, sonra kendim yeniden açılırım.' : `Iris ${version} hazır`}</span>
      {!busy && <button className="primary" onClick={go}>{bad ? 'Tekrar dene' : 'Güncelle'}</button>}
      {!busy && <button className="quiet" onClick={() => setVersion(null)}>Sonra</button>}
    </div>
  )
}

export function UpdateCheck() {
  const [note, setNote] = useState('')
  const look = async () => {
    setNote('Bakıyorum')
    try {
      const v = await host.updateCheck()
      if (!v) return setNote('Iris güncel.')
      setNote(`Iris ${v} bulundu, indiriyorum.`)
      await host.updateInstall()
    } catch { setNote('Güncelleme sunucusuna ulaşamadım.') }
  }
  return <div className="row"><button type="button" onClick={() => void look()}>Güncelleme var mı?</button><small>{note || `Sürüm ${__VERSION__}`}</small></div>
}
