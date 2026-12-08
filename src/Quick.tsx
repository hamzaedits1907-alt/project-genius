import { emitTo, listen } from '@tauri-apps/api/event'
import { useEffect, useRef, useState } from 'react'
import { Aperture } from './Aperture'
import { host } from './host'
import { Markdown } from './Markdown'

export function Quick() {
  const [text, setText] = useState('')
  const [answer, setAnswer] = useState('')
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const off = listen<{ text: string; done: boolean }>('quick-answer', ({ payload }) => { setAnswer(payload.text); setBusy(!payload.done) })
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') void host.hideQuick() }
    const focus = () => { input.current?.focus(); document.querySelector('.quick')?.getAnimations().forEach((a) => a.play()) }
    addEventListener('keydown', key)
    addEventListener('focus', focus)
    return () => { void off.then((f) => f()); removeEventListener('keydown', key); removeEventListener('focus', focus) }
  }, [])
  const go = () => {
    if (busy || !text.trim()) return
    setBusy(true)
    setAnswer('')
    void emitTo('main', 'quick-ask', text.trim())
    setText('')
  }
  return (
    <div className="quick">
      <form onSubmit={(e) => { e.preventDefault(); go() }}>
        <Aperture size={30} busy={busy} />
        <input ref={input} autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="Iris'e sor" aria-label="Iris'e sor" />
        <kbd>Esc</kbd>
      </form>
      <div className="quick-answer" aria-live="polite">{answer && <Markdown text={answer} />}</div>
      <button className="quiet" onClick={() => { void host.showMain(); void host.hideQuick() }}>Iris'i aç</button>
    </div>
  )
}
