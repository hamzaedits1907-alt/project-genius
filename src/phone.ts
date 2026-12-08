// What Iris says when the person is not at the computer also goes to their phone.
import { host } from './host'
import { getState, type Asking } from './store'

export const newTopic = () => `iris-${[...crypto.getRandomValues(new Uint8Array(24))].map((b) => 'abcdefghijkmnpqrstuvwxyz23456789'[b % 32]).join('')}`

const away = () => !document.hasFocus()

export function tellPhone(text: string) {
  const { phone, nick } = getState().settings
  if (phone && away()) void host.phoneSend(phone, nick || 'Iris', text, []).catch(() => {})
}

/** A question of a job. Where they allowed it, the answer can come from the phone; only for this one question. */
export async function askPhone(work: string, q: Asking, about: string) {
  const { phone, phoneYes } = getState().settings
  if (!phone || !away()) return
  const code = crypto.randomUUID()
  const can = phoneYes && !q.browser
  const text = `${q.title}\n${can ? [q.detail, q.code].filter(Boolean).join('\n') : 'Cevap vermek için bilgisayara geç.'}`
  // What does not fit on the phone cannot be agreed to there.
  const whole = text.length <= 1500
  const start = Math.floor(Date.now() / 1000) - 5
  try {
    await host.phoneSend(phone, about, text, can && whole ? [[q.yes, `yes ${code}`], ['Hayır', `no ${code}`]] : [])
    if (!can || !whole) return
    for (let i = 0; i < 360 && getState().asks[work] === q; i++) {
      await new Promise((r) => setTimeout(r, 10_000))
      if (getState().asks[work] !== q) return
      const got = await host.phoneAnswers(phone, start).catch((): string[] => [])
      // A no wins over a yes.
      if (got.includes(`no ${code}`)) return q.answer(false)
      if (got.includes(`yes ${code}`)) return q.answer(true)
    }
  } catch { /* no internet: the question still stands on the computer */ }
}
