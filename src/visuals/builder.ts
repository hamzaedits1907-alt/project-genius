// Small apps that Iris builds into the conversation. A model writes them; they run in a box that reaches nothing.
import { ask, textOf, ULTRA, type Msg } from '../ai'
import { host, inApp, onWeb } from '../host'
import { getState } from '../store'
import shell from './shell.html?raw'

export const BUILDER = `You build small, finished, beautiful interactive apps that run inside a chat, 400 to 740 px wide. Answer with HTML only: the inside of <body>, with one <style> if you need it and one <script> at the end. No explanation, no <html>, no <head>.

The box it runs in
- Nothing from outside: no network, no CDN, no libraries, no fonts, no images except inline SVG, canvas and emoji where an emoji really is the content (a game piece). Plain modern JavaScript. No localStorage, alert, prompt, links or form posts.
- It is already styled, dark with an orange accent. Plain elements look right: button, button.primary, input, input[type=range], input.switch (a checkbox), select, textarea, table, progress, label. Classes: .card, .grid (columns that wrap), .row (a line), .grow, .big (a large number), .badge (.ok .warn .bad), .muted, .seg (a group of buttons, the chosen one has class "on"). body is already a column with gaps and padding. Colours only as variables: --bg --card --lift --line --text --soft --muted --accent --on-accent --blue --green --yellow --red. Write little CSS of your own: only what is special about this app.
- iris.chart(element, {type: 'line' | 'bar', labels: [], series: [{name, data: []}], unit}) draws a chart; call it again to update. iris.gauge(element, {value, min, max, label, unit, zones: [{from, to, color}], compass: true}) draws a round instrument with ticks, needle, number and unit; call it again to move the needle smoothly (compass: a turning rose for headings). Use it for every dial. iris.fmt(number) writes numbers the Turkish way. iris.toast(text).
- iris.stage(canvas, (g, w, h, dt) => { ... }) draws on a <canvas id=...>: it is called for every frame, already cleared and sized; w and h are the size in pixels to draw in, dt the seconds since the last frame. Move and draw everything in there, from the first frame on. Never set width, height or size of a canvas yourself and write no loop of your own.
- let s = await iris.load({...start values}) gives back what was kept (wrap your script in (async () => { ... })()); iris.save(s) keeps it: call it after changes if the person would be sorry to lose it.
- iris.say(text) puts a sentence into the person's message box to Iris, for "ask Iris about this" buttons. Use only if it really helps.

What makes it good
- It works completely. Every control does something at once and everything that depends on it changes. No placeholder, no "coming soon", no dead button. It starts in an interesting state with sensible values, not empty.
- It is honest: it cannot reach any computer, service or person. Never act as if it did (no fake sending, buying, connecting, live data). Simulated things are called a simulation.
- Design it like a product designer would: first decide what the hero is and give it half the space; group the controls compactly (a label with its value on one line, the slider below it); let the rest be quiet. Show a value once: not next to its slider AND in a dial; a unit once. No inner scrolling, no fixed heights, no 100vh, no overflow: the app grows and the chat scrolls. Never uppercase labels, no letter spacing. Two columns at most, that fold into one below 520 px.
- Things belong together: values influence each other as in reality (throttle changes speed over time, flaps slow it down), and something visibly lives, like a horizon that tilts or a scene that moves.
- One clear centre: the thing it is about is big (the number, the board, the gauge, the instrument), the controls sit right next to it. A heading only if it says something the card around the app does not (the app's title is shown above it already). No intro text, no footer.
- Specific to its subject: a flight panel has round instruments that turn, drawn in SVG; a game has a real board on canvas; a planner has real days. Draw with SVG or canvas rather than rows of identical cards.
- Games: playable at once, keys and pointer both, clear goal, score, restart, gets harder; requestAnimationFrame with real time steps; always with iris.stage, never your own sizing; before the start the scene is drawn already, with the ship or the board on it; a start button above or over the canvas, so that keys have focus; arrow keys with preventDefault.
- Right sums. Check the formulas. Guard against empty input, division by zero, negative values.
- Text in the language of the request, short, natural Turkish if Turkish. Sentence case.
- Labels for every input, buttons with words or aria-label.
- At most 350 lines. Finish it: it must end with </script>.`

export const pageOf = (html: string) => shell.split('<!--APP-->').join(html)

/** Takes the app out of what the model said. */
export function readApp(said: string): string {
  let h = said.replace(/<think>[\s\S]*?<\/think>/g, '')
  h = h.match(/```(?:html)?\s*\n([\s\S]*?)```/)?.[1] ?? h.replace(/```(?:html)?/g, '')
  h = h.match(/<body[^>]*>([\s\S]*?)(<\/body>|$)/i)?.[1] ?? h
  h = h.slice(Math.max(h.indexOf('<'), 0)).trim()
  if (h.length < 60 || !h.includes('<')) throw new Error('that was no app')
  if ((h.match(/<script/gi)?.length ?? 0) !== (h.match(/<\/script>/gi)?.length ?? 0)) throw new Error('it was cut off before the end; make it shorter')
  if (/(src|href)\s*=\s*["']?https?:|\bfetch\(|XMLHttpRequest|import\(/i.test(h)) throw new Error('it tries to load something from outside')
  return h
}

/** An empty page with loose rules of its own: on the web Iris's own rules let nothing of this run. */
export const BOX = `${import.meta.env.BASE_URL}mini.html`
export const appUrl = (id: string) => `http://irisapp.localhost/${id}`

/** Runs it out of sight for a moment and hears whether it breaks. */
export async function tryOut(id: string, html: string): Promise<string> {
  return new Promise((done) => {
    const f = document.createElement('iframe')
    f.sandbox.add('allow-scripts')
    // On the screen but not to be seen: elsewhere the browser does not draw, and then nothing can break.
    f.style.cssText = 'position:fixed;left:0;top:0;width:700px;height:600px;border:0;opacity:0.001;pointer-events:none;z-index:-1'
    const end = (why: string) => { clearTimeout(t); removeEventListener('message', hear); f.remove(); done(why) }
    let t = setTimeout(() => end('it did not start'), 6000)
    const hear = (e: MessageEvent) => {
      if (e.source !== f.contentWindow) return
      const m = e.data?.iris
      if (m?.error) end(`JavaScript error: ${m.error}`)
      else if (m?.ready) { clearTimeout(t); t = setTimeout(() => f.contentWindow?.postMessage({ irisTry: true }, '*'), 1500); setTimeout(() => end(''), 6000) }
      else if (m?.tried) end(m.tried === 'ok' ? '' : String(m.tried))
    }
    addEventListener('message', hear)
    if (inApp) f.src = appUrl(id)
    else if (onWeb) { f.src = BOX; f.onload = () => f.contentWindow?.postMessage({ irisPage: pageOf(html) }, '*') }
    else f.srcdoc = pageOf(html)
    document.body.append(f)
  })
}

export async function buildApp(requestId: string, describe: string, before?: string): Promise<string> {
  const { provider, model, style } = getState().settings
  const id = `app-${crypto.randomUUID()}`
  const msgs: Msg[] = [{ role: 'user', content: `${before ? `This is the app as it is:\n\n${before}\n\nGive the whole app again with this changed, the rest as it was:\n` : 'Build this app:\n'}${describe}${style ? `\n\n(How they like things: ${style})` : ''}` }]
  let wrong = ''
  for (let i = 0; i < 3; i++) {
    const said = await ask({ id: requestId, provider, model: provider === 'nvidia' ? ULTRA : model, long: true, system: BUILDER, messages: msgs, tools: [], onUpdate: () => {} })
    let html = ''
    try {
      html = readApp(textOf(said))
      await host.save(id, html)
      wrong = await tryOut(id, html)
      if (!wrong) return id
    } catch (e) {
      wrong = e instanceof Error ? e.message : String(e)
      if (wrong === 'cancelled') throw e
    }
    msgs.splice(1, msgs.length, { role: 'assistant', content: html || textOf(said).slice(0, 2000) }, { role: 'user', content: `I tried it: ${wrong}. Give the whole corrected app.` })
  }
  throw new Error(`the app did not work (${wrong})`)
}
