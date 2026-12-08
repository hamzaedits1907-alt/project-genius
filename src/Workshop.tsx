import { FolderOpen, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { host } from './host'
import { patch, useIris } from './store'

/** The open folder, next to the chat. Iris does the editing; this is for looking. */
export function Workshop() {
  const folder = useIris((s) => s.workspace)
  const version = useIris((s) => s.wsVersion)
  const allowed = useIris((s) => s.filesAllowed)
  const [files, setFiles] = useState<string[]>([])
  const [file, setFile] = useState<string | null>(null)
  const [text, setText] = useState('')
  useEffect(() => { if (folder) host.wsList().then(setFiles, () => setFiles([])) }, [folder, version])
  useEffect(() => { if (file) host.wsRead(file).then(setText, (e) => setText(String(e))) }, [file, version])
  const pick = async () => {
    const got = await host.pickWorkspace().catch(() => null)
    if (got) { setFile(null); patch({ workspace: got, filesAllowed: false }) }
  }
  return (
    <aside className="workshop" aria-label="Atölye">
      <header>
        <h2>Atölye</h2>
        <button className="icon" aria-label="Atölyeyi kapat" onClick={() => patch({ workshopOpen: false })}><X size={18} /></button>
      </header>
      {!folder ? (
        <div className="empty">
          <p>Bir klasör aç, Iris içindeki dosyalarla çalışsın: kod yazsın, düzeltsin, çalıştırsın. Değişikliklerden ve komutlardan önce sana sorar.</p>
          <button className="primary" onClick={() => void pick()}>Klasör aç</button>
        </div>
      ) : (
        <>
          <button className="folder" title={folder} onClick={() => void pick()}><FolderOpen size={16} strokeWidth={1.75} /><span>{folder.split(/[\\/]/).pop()}</span></button>
          {allowed && <p className="allowed">Dosya izni açık <button onClick={() => patch({ filesAllowed: false })}>Geri al</button></p>}
          <ul className="files">{files.map((f) => <li key={f}><button aria-current={f === file} onClick={() => setFile(f === file ? null : f)}>{f}</button></li>)}</ul>
          {file && <pre className="viewer">{text}</pre>}
        </>
      )}
    </aside>
  )
}
