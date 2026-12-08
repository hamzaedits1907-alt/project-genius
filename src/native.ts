// Iris is a program, not a page: nothing of the browser underneath may show.
import { plain } from './visuals/markup'

const KEYS = /^(F3|F5|F7|F12)$/
/** Keys that belong to browsers. What people use to write stays. */
export const browserKey = (e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'shiftKey' | 'altKey'>) =>
  KEYS.test(e.key) || (e.ctrlKey && !e.altKey && /^[rpfgujsoh+=\-0]$/i.test(e.key)) || (e.ctrlKey && e.shiftKey && /^[ijcr]$/i.test(e.key)) || (e.altKey && !e.ctrlKey && /^Arrow(Left|Right)$/.test(e.key))

function menu(x: number, y: number, items: [string, () => void][]) {
  document.querySelector('.menu')?.remove()
  const box = document.createElement('div')
  box.className = 'menu'
  box.setAttribute('role', 'menu')
  // The text that is marked must stay so while they choose.
  box.onmousedown = (e) => e.preventDefault()
  for (const [name, act] of items) {
    const b = document.createElement('button')
    b.setAttribute('role', 'menuitem')
    b.textContent = name
    b.onclick = () => { close(); act() }
    box.append(b)
  }
  const close = () => { box.remove(); removeEventListener('mousedown', away, true); removeEventListener('keydown', esc, true); removeEventListener('blur', close); removeEventListener('wheel', close) }
  const away = (e: Event) => { if (!box.contains(e.target as Node)) close() }
  const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close() } }
  document.body.append(box)
  box.style.left = `${Math.min(x, innerWidth - box.offsetWidth - 8)}px`
  box.style.top = `${Math.min(y, innerHeight - box.offsetHeight - 8)}px`
  addEventListener('mousedown', away, true)
  addEventListener('keydown', esc, true)
  addEventListener('blur', close)
  addEventListener('wheel', close)
}

const copy = (t: string) => void navigator.clipboard.writeText(t).catch(() => {})

export function likeAProgram() {
  addEventListener('keydown', (e) => { if (browserKey(e)) e.preventDefault() }, true)
  addEventListener('wheel', (e) => { if (e.ctrlKey) e.preventDefault() }, { passive: false, capture: true })
  // Files may be dropped where Iris takes them; anywhere else the page would be replaced by the file.
  addEventListener('dragover', (e) => e.preventDefault())
  addEventListener('drop', (e) => e.preventDefault())
  addEventListener('dragstart', (e) => { if (e.target instanceof Element && e.target.closest('a, img') ) e.preventDefault() })
  // The middle button scrolls or opens a window in a browser.
  addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault() })
  addEventListener('auxclick', (e) => { if (e.target instanceof Element && e.target.closest('a')) e.preventDefault() })
  addEventListener('contextmenu', (e) => {
    e.preventDefault()
    if (document.documentElement.dataset.page !== 'app') return
    const t = e.target as Element
    const field = t.closest<HTMLInputElement | HTMLTextAreaElement>('textarea, input:not([type=checkbox], [type=radio], [type=range], [type=file])')
    const items: [string, () => void][] = []
    if (field && !field.disabled) {
      field.focus()
      const some = field.selectionStart !== field.selectionEnd && field.type !== 'password'
      if (some) items.push(['Kes', () => document.execCommand('cut')], ['Kopyala', () => document.execCommand('copy')])
      items.push(['Yapıştır', () => void navigator.clipboard.readText().then((s) => { field.focus(); document.execCommand('insertText', false, s) }).catch(() => {})])
      if (field.value) items.push(['Tümünü seç', () => field.select()])
    } else {
      const picked = getSelection()?.toString() ?? ''
      const said = t.closest<HTMLElement>('.iris .prose, .me, .ui')
      if (picked.trim()) items.push(['Kopyala', () => copy(picked)])
      else if (said) items.push(['Mesajı kopyala', () => copy(plain(said.innerText))])
      const link = t.closest('a')?.href
      if (link?.startsWith('http') && !link.includes('tauri.localhost')) items.push(['Bağlantıyı kopyala', () => copy(link)])
    }
    if (items.length) menu(e.clientX, e.clientY, items)
  })
}
