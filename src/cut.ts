import { flushSync } from 'react-dom'

/** Changes the picture like a film cut: the old one flows into the new one. */
export function cut(change: () => unknown, kind: 'page' | 'voice' | 'voice-end' = 'page') {
  if (!document.startViewTransition || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return void change()
  const root = document.documentElement
  root.dataset.cut = kind
  const t = document.startViewTransition(async () => {
    await change()
    flushSync(() => {})
  })
  t.ready.catch(() => {}) // another cut came in between
  void t.finished.catch(() => {}).finally(() => { if (root.dataset.cut === kind) delete root.dataset.cut })
}
