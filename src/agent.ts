import { ask, imagesOf, mustLookUp, PROVIDERS, textOf, type Call, type Msg, type Part } from './ai'
import { host } from './host'
import { comesToMind, learnSoon, notesFor } from './memory'
import { systemPrompt } from './persona'
import { editChat, getState, isWork, MAIN, newChat, openChat, patch, setMessages } from './store'
import { hasRead, runTool, toolSpecs, type Place } from './tools'

const FAR = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]|\bçince|\bjapon|\bkore|kanji|hiragana/i
const FAR_ALL = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]+/g
const MAX_STEPS = 30
const MAX_WORK = 60
/** Says that it is on it. */
const PROMISE = /hazır ol(unca|duğunda)|bitince|bulunca|üstünde|araştırıyorum|hallediyorum|hazırlıyorum|başladım/i

/** Something more is said while Iris is still at it: it is heard at the next step. */
export function steer(id: string, text: string) {
  const { pending } = getState()
  patch({ pending: { ...pending, [id]: [...(pending[id] ?? []), text] } })
}
function heard(id: string): string[] {
  const { [id]: got, ...pending } = getState().pending
  if (got) patch({ pending })
  return got ?? []
}

export function friendly(e: string): string {
  if (e.includes('used-up')) return 'Bugünkü ücretsiz hakkın bitti, yarın yenilenir. Kendi anahtarını eklersen sınır kalkar: Ayarlar, Yapay zekâ.'
  if (e.includes('all-used')) return 'Iris bugün çok yoğundu ve ortak hakkın tamamı bitti. Kendi anahtarınla devam edebilirsin.'
  if (/locked|signed-out/.test(e)) return 'Hesabınla bağlantı koptu. Ayarlardan çıkıp yeniden giriş yap.'
  if (e.includes('no-key')) return 'Bu sağlayıcı için anahtar yok. Ayarlardan ekleyebilirsin.'
  if (/HTTP 40[13]/.test(e)) return 'Sağlayıcı anahtarı kabul etmedi. Ayarlardan kontrol et.'
  if (/HTTP 429|quota/i.test(e)) return 'Sağlayıcının kotası doldu. Biraz bekle ya da ayarlardan başka bir sağlayıcı seç.'
  if (/HTTP 5\d\d|timeout|timed out|high demand|overloaded/i.test(e)) return 'Yapay zekâ sağlayıcısı şu an çok yoğun. Birazdan tekrar dene.'
  if (/error sending|dns|connect/i.test(e)) return 'İnternete ulaşamadım. Bağlantını kontrol et.'
  return `Bir şey ters gitti: ${e.slice(0, 200)}`
}

/** Left alone, a model researches for ever. They want a good answer soon. */
function hurry(id: string, step: number): string {
  const w = getState().works.find((x) => x.id === id)
  const plan = w?.plan ? `\n\nYour plan stands at ${w.done ?? 0} of ${w.plan.length}. If more is finished, call plan together with your next call.` : ''
  return plan + (step < 8 ? '' : step < 14 ? `\n\nYou have worked ${step} rounds. If you were only looking things up, you have nearly enough: one or two more at most, then finish.` : `\n\nYou have worked ${step} rounds. Unless you are in the middle of doing something on a website, STOP looking things up: save the document if one is wanted and give the result now, with what you have. Say what you could not confirm.`)
}

/** What can be looked up side by side. */
const READS = /^(web_search|read_page|weather|currency|calculate)$/

/** A question in a picture: it is read out first, because the model that sees is not the one that thinks best. */
const PUZZLE = /çöz|soru|ipucu|kontrol|doğru mu|ödev|test|kart/i
async function readOut(request: string, m: Msg): Promise<string> {
  const { provider, model } = getState().settings
  const a = await ask({
    id: request, provider, model, quick: true, tools: [], onUpdate: () => {},
    system: 'You read pictures out for someone who cannot see them. Copy every word and formula exactly (formulas as LaTeX in $), keep the numbering and the answer options, include what is written by hand and say that it is. Describe every figure, graph and table completely: each label, length, angle, axis and value. Solve nothing. If it is a picture of a screen, read out the task on it and leave out menus and windows around it.',
    messages: [{ role: 'user', content: [{ type: 'text', text: 'Read this out.' }, ...imagesOf(m).map((url): Part => ({ type: 'image_url', image_url: { url } }))] }],
  })
  return textOf(a).trim()
}

type How = { files?: Msg['files'];  onText?: (t: string) => void; /** Iris's own clock speaks, not the person. */ wake?: boolean; /** Without any tools. */ bare?: boolean; /** The answer is read out. */ spoken?: boolean }

/** Sends a message (or, without text, tries the last one again) and works until the answer is finished. */
export async function send(chatId: string | null, text: string, images: string[] = [], how: How = {}): Promise<string> {
  const id = chatId ?? newChat(text)
  if (getState().running[id]) return id
  const request = crypto.randomUUID()
  // A job has been agreed to; an alarm has not.
  const alone = how.wake && !isWork(id)
  let msgs: Msg[] = getState().messages[id] ?? []
  const keep = (...add: Msg[]) => setMessages(id, (msgs = [...msgs, ...add]))
  const stopped = () => getState().running[id] !== request

  patch({ running: { ...getState().running, [id]: request }, errors: { ...getState().errors, [id]: '' } })
  if (!chatId) await openChat(id)
  if (text || images.length || how.files?.length) {
    const parts: Part[] = images.map((url) => ({ type: 'image_url', image_url: { url } }))
    keep({ role: 'user', ...(how.wake ? { wake: true } : { at: Date.now() }), ...(how.files?.length ? { files: how.files } : {}), content: images.length ? [...parts, { type: 'text', text: text || 'Buna bak.' }] : text })
  }
  if (id !== MAIN && !isWork(id)) editChat(id, { at: Date.now() })

  const mind = text && !how.wake ? await comesToMind(id, msgs) : ''
  try {
    for (let step = 0; !stopped(); step++) {
      for (const t of heard(id)) keep({ role: 'user', content: t })
      if (step === (isWork(id) ? MAX_WORK : MAX_STEPS)) throw new Error('çok uzun sürdü, burada durdum. "Devam et" dersen sürdürürüm.')
      const s = getState()
      const place: Place = id === MAIN ? 'main' : isWork(id) ? 'work' : s.chats.find((c) => c.id === id)?.workshop ? 'workshop' : 'chat'
      // Only where the model that answers well is blind.
      if (s.settings.provider === 'nvidia' && s.settings.model === PROVIDERS[0].models[0] && PUZZLE.test(text)) {
        const i = msgs.findLastIndex((m) => imagesOf(m).length)
        if (i >= 0 && !msgs[i].seen && i > msgs.findLastIndex((m) => m.role === 'user' && !m.hidden) - 1) {
          const seen = await readOut(request, msgs[i]).catch(() => '')
          if (stopped()) break
          if (seen) msgs = msgs.map((m, k) => (k === i ? { ...m, seen } : m))
        }
      }
      const model = s.settings.model
      const answer = await ask({
        id: request,
        provider: s.settings.provider,
        model,
        quick: how.spoken,
        must: step === 0 && !how.wake && !how.bare && !isWork(id) && place !== 'workshop' && text.length < 300 && mustLookUp(text) ? 'web_search' : undefined,
        system: systemPrompt({ ...s, memory: notesFor(s.memory, text) }, place, !!how.spoken) + mind + (isWork(id) ? hurry(id, step) : ''),
        messages: msgs,
        whole: isWork(id),
        tools: how.bare ? [] : toolSpecs(alone ? 'alone' : place, s.workspace),
        onUpdate: (m) => {
          if (stopped()) return
          setMessages(id, [...msgs, { ...m }], false)
          how.onText?.(String(m.content ?? ''))
        },
      })
      // Now and then a word of another script slips in.
      if (typeof answer.content === 'string' && !FAR.test(msgs.slice(-8).map(textOf).join(' '))) answer.content = answer.content.replace(FAR_ALL, '') || null
      keep(answer)
      if (!answer.tool_calls?.length) {
        if (getState().pending[id]?.length) continue
        // Models like to repeat "I am on it" from earlier without doing anything. Nothing said by itself is ever true.
        if (step === 0 && place === 'main' && !alone && PROMISE.test(textOf(answer)) && !getState().works.some((w) => ['queued', 'running', 'waiting'].includes(w.state))) {
          msgs = msgs.slice(0, -1)
          keep({ role: 'user', hidden: true, content: '[Not from the person: you were about to say that you are on it, but no job is under way. Call start_work now, or do it with another tool, or answer without promising anything.]' })
          continue
        }
        break
      }
      const pictures: Msg[] = []
      const one = async (call: Call): Promise<string> => {
        let out = 'Stopped by the person.'
        if (!stopped()) {
          try {
            const r = await runTool(request, call.function.name, JSON.parse(call.function.arguments || '{}'), id, alone)
            out = r.text
            if (r.image) pictures.push({ role: 'user', hidden: true, content: [{ type: 'text', text: 'Picture of the screen:' }, { type: 'image_url', image_url: { url: r.image } }] })
          } catch (e) {
            out = `Failed: ${e instanceof Error ? e.message : e}`
            // Providers reject a conversation that contains unreadable arguments.
            if (e instanceof SyntaxError) call.function.arguments = '{}'
          }
        }
        // Every call needs its result, also after Stop, or the conversation cannot go on.
        return out.slice(0, 30_000)
      }
      // Side by side only where no question to the person can come up.
      const calls = answer.tool_calls
      const together = calls.every((c) => READS.test(c.function.name)) && !hasRead(id) ? await Promise.all(calls.map(one)) : null
      for (const [i, call] of calls.entries()) keep({ role: 'tool', tool_call_id: call.id, content: together ? together[i] : await one(call) })
      if (pictures.length) {
        // An old picture of the screen is let go once there is a new one.
        msgs = msgs.map((m) => (m.hidden && Array.isArray(m.content) ? { ...m, content: '[an older screen picture]' } : m))
        keep(...pictures)
      }
    }
  } catch (e) {
    const partial = (e as { partial?: string }).partial
    if (partial) keep({ role: 'assistant', content: partial })
    else setMessages(id, msgs)
    const why = e instanceof Error ? e.message : String(e)
    if (!stopped() && why !== 'cancelled') patch({ errors: { ...getState().errors, [id]: friendly(why) } })
  } finally {
    if (!stopped()) {
      const { [id]: _done, ...running } = getState().running
      patch({ running })
      if (text && !how.wake) learnSoon(id)
    }
  }
  return id
}

export function stop(id: string) {
  const { [id]: request, ...running } = getState().running
  if (!request) return
  patch({ running })
  if (isWork(id)) getState().asks[id]?.answer(false)
  else getState().asking?.answer(false)
  // What was said and not heard yet goes back into the message box.
  const lost = heard(id)
  if (lost.length && getState().current === id) patch({ draft: lost.join('\n') })
  void host.cancel(request)
}
