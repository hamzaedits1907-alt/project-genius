// Small apps that Iris builds into the conversation. A model writes them; they run in a box that reaches nothing.
import { ask, textOf, type Msg } from '../ai'
import { host, inApp, onWeb } from '../host'
import { getState } from '../store'
import { dress, undress, WORLD_LIST, WORLDS } from './kit'
import { photos } from './photos'
import game from './game.js.txt?raw'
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
- Text in buttons, never only an icon.
- Right sums. Check the formulas. Guard against empty input, division by zero, negative values.
- Text in the language of the request, short, natural Turkish if Turkish. Sentence case.
- Labels for every input, buttons with words or aria-label.
- At most 350 lines. Finish it: it must end with </script>.`

export const pageOf = (html: string) => shell.split('<!--GAME-->').join(html.includes('iris.game(') ? `<script>${game}</script>` : '').split('<!--APP-->').join(html)

/** Takes the app out of what the model said. */
export function readApp(said: string): string {
  let h = said.replace(/<think>[\s\S]*?<\/think>/g, '')
  h = h.match(/```(?:html)?\s*\n([\s\S]*?)```/)?.[1] ?? h.replace(/```(?:html)?/g, '')
  h = h.match(/<body[^>]*>([\s\S]*?)(<\/body>|$)/i)?.[1] ?? h
  h = h.slice(Math.max(h.indexOf('<'), 0)).trim()
  if (h.length < 60 || !h.includes('<')) throw new Error('that was no app')
  if ((h.match(/<script/gi)?.length ?? 0) !== (h.match(/<\/script>/gi)?.length ?? 0)) throw new Error('it was cut off before the end; make it shorter')
  if (/(src|href)\s*=\s*["']?https?:|\bfetch\(|@import\s+(?:url\()?["']?https?:(?!\/\/fonts\.googleapis\.com\/)|XMLHttpRequest|import\(/i.test(h)) throw new Error('it tries to load something from outside')
  return h
}

const GAME = `You write small browser games that are fun at once. A game engine is there already (start picture, game over, score, record, keys, touch, sound, particles, backgrounds, pictures). You write only what happens. Answer with HTML only, exactly in this form, no explanation, the numbers and names are only an example:

<canvas id="c"></canvas>
<script>
iris.game('#c', {
  title: 'Name of the game',
  how: 'Ok tuşları ya da parmağınla yönlendir',   // one short line
  touch: 'drag',      // on a phone: 'drag' (things follow the finger), 'tap' (one tap = G.hit), or 'pad' (arrow buttons appear)
  scene: 'space',     // sky, night, space, sea, under (under water), forest, city, desert, snow, candy, lava, road (seen from above), or a colour like '#123456'
  reset(G) { G.me = { x: 100, y: 300, r: 24 }; G.foes = [] },   // a new round begins
  step(G, dt) { },    // 60 times a second: move everything. dt in seconds
  draw(G) { },        // draw everything; the background is there already
})
</script>

THE PICTURE is always 800 wide and 480 high: use the numbers, never ask for a size. x to the right, y down. Ground for walking games: y = 410.

WHAT G HAS
G.left G.right G.up G.down (true while held; arrows, WASD, or finger), G.hit (true for one step when space, Enter or a tap comes), G.hold (space or finger is down), G.px G.py (the mouse or finger, 0 to 800 and 0 to 480)
G.t (seconds since the round began), G.score (write to it: G.score += 10), G.lives (set it in reset to show hearts), G.scroll (add to it to move the background: G.scroll += 200 * dt)
G.rnd(a, b) a random number, G.pick(list) a random one
G.near(a, b) whether two things touch: both have x, y (the middle) and r. Use r a little smaller than it looks.
G.every(name, seconds) true once each time that many seconds have gone by: if (G.every('foe', 1.2)) G.foes.push({...})
G.sound('coin' | 'jump' | 'hit' | 'boom' | 'shoot' | 'power' | 'win')
G.burst(x, y, colour, how many), G.shake(1 to 10), G.pop(x, y, '+10', colour) words that float up
G.over('why') ends the round (loses), G.win('words') ends it (won)
Drawing: G.put(emoji, x, y, size, { angle, flip, alpha, wobble: true, shadow: true }) — put pictures with emoji, always, they look best: 🚗 🐱 👾 🍎 🪙 ⭐ 🌵 🚀 ☄️ 🐟 🦈 👻 🧱 💣 🏀. The player 70 to 90, others 44 to 80, a boss 140; the middle is at x, y. (Emoji that look to the left by nature — 🚗 🐱 🐟 🏃 🦈 — get flip: true to look to the right.)
For racing seen from above: scene 'road' (the road is between x = 140 and 660, four lanes with middles at 205, 335, 465, 595), G.scroll += speed * dt, the player at y = 390, others come from y = -80 downwards, and every car with G.car(x, y, size 80, colour, angle): it looks upwards.
G.box(x, y, w, h, colour, corner) from the top left, G.ball(x, y, r, colour), G.line(x1, y1, x2, y2, colour, width), G.text(words, x, y, size, colour), G.bar(x, y, w, share 0..1, colour), and G.g, the plain canvas context.

WHAT MAKES IT FUN
- Something is happening from the first second. Something to want every second, something to fear every second.
- Easy for ten seconds, then harder bit by bit: let hard = Math.min(G.t / 60, 1) and speeds and gaps use it. It must always be possible to survive.
- After 15 and 30 seconds something new comes: another enemy, a power (shield, magnet, slow time, double), a golden thing, a boss with a G.bar.
- Every good thing: G.sound, G.burst and G.pop. Every bad thing: G.shake, G.sound('hit') and G.burst.
- Movement with weight: speeds that grow and fade (vx += ...; vx *= 0.9 ** (dt * 60)), jumps with gravity about 1800, jump speed about -700. Keep the player inside the picture.
- Remove things that have left the picture: G.foes = G.foes.filter((f) => f.x > -60 && !f.gone).
- Combos, near misses, streaks: reward the brave.
- A puzzle, board or card game: use G.hit with G.px, G.py to see what was pressed; show what is chosen and allowed; all the rules are right; the computer plays sensibly; tell whose turn it is with G.text; end with G.win or G.over. No scene needed: a colour.
- Everything the player reads is in the language of the request.

RULES FOR THE CODE
- Everything that changes lives in G and is made new in reset. Declare every function and const once. Helper functions go above iris.game. No loops of your own, no requestAnimationFrame, no listeners, no own start picture, no score, record or hearts drawn by you (the engine shows them at the top left and right), no own sound or canvas size.
- 120 to 260 lines: everything in the plan is in it, above all what comes LATER and the twist. At least four kinds of things on the picture, and never an empty picture: something new every 0.4 to 0.9 seconds. Check that every property you use was made before.`

export const SITE = `You are a designer who builds websites that people remember. The design (type, colours, layouts, movement) is ready as classes; you compose a page from them, write every word of it, and add one thing of your own. Answer with HTML only: the inside of <body>. No explanation, no <html>, no <head>.

THE PARTS. Use these classes exactly; the CSS for them is there already.
<header class="nav"><a class="logo" href="#">Name</a><nav><a href="#menu">Menü</a>…3 to 5</nav><a class="btn" href="#…">…</a></header>

The first screen, one of these five (the plan says which):
<section class="hero full"><img src="photo:1" alt="…"><div><h1>…</h1><p>…</p><div class="acts"><a class="btn" href="#…">…</a><a class="btn quiet" href="#…">…</a></div></div></section>
<section class="hero half"><div><h1>…</h1><p>…</p><div class="acts">…</div></div><figure><img src="photo:1" alt="…"></figure></section>
<section class="hero big"><h1>Two or three words</h1><div><p>…</p><div class="acts">…</div></div><figure><img src="photo:1" alt="…"></figure></section>
<section class="hero frame"><h1>…</h1><figure><img src="photo:1" alt="…"></figure><p>…</p><div class="acts">…</div></section>
<section class="hero collage"><div><h1>…</h1><p>…</p><div class="acts">…</div></div><div class="pics"><figure><img src="photo:1" alt="…"></figure><figure><img src="photo:2" alt="…"></figure><figure><img src="photo:3" alt="…"></figure></div></section>

Sections: <section id="…"> with an <h2> first; add class alt (second background), deep (dark) or color (accent) to some, never two of the same next to each other. Inside:
- one big statement: <p class="say">two or three sentences</p>
- prices, dishes, services, programme, dates: <ul class="list"> (or "list cols" for two columns) <li><b>Name</b><span>what it is</span><em>250 TL</em></li>
- picture and text: <section class="two"> (or "two flip") <figure><img …></figure><div><h2>…</h2><p>…</p><p>…</p></div></section>
- heading stays on the left while the right scrolls: <section class="aside"><h2>…</h2><div>anything</div></section>
- pictures in a row: <div class="strip"><figure><img …><figcaption>…</figcaption></figure>…3 or more</div>
- big and small boxes: <div class="tiles"><div><img …><h3>…</h3><p>…</p></div><div><h3>…</h3><p>…</p></div>…5 of them</div>
- things in an order: <ol class="steps"><li><h3>…</h3><p>…</p></li>…3 or 4</ol>
- address, phone, numbers that are known: <dl class="facts"><div><dt>Adres</dt><dd>…</dd></div>…</dl>
- opening hours: <table class="hours"><tr><td>Pazartesi</td><td>09.00–20.00</td></tr>…all seven days</table>
- a running line of words: <section class="ticker"><span>word</span><span>·</span><span>word</span>…</section>
- one picture over the whole width: <section class="wide"><img src="photo:4" alt="…"></section>
- questions: <details><summary>…</summary><p>…</p></details>
- tabs: <div role="tablist"><button role="tab" aria-controls="a">…</button>…</div><div id="a">…</div><div id="b">…</div>
- a form: <form data-done="what it says afterwards"><label>Adın<input required></label>…<button>…</button></form>
- choosing and seeing the result (for the signature): <section class="deep"><h2>…</h2><div class="desk"><div><h3>Gün</h3><div class="chips" id="day"><button data-value="Salı">Salı</button>…</div><h3>…</h3><div class="chips" id="extra" data-many>…</div></div><div class="sum"><p>…</p><output id="total">350 TL</output><p id="what">…</p></div></div></section>. Pressing a chip marks it by itself (data-many: several) and sends a change event on its .chips box; read box.dataset.value (several: joined with ", "; missing until pressed). Your script listens for change and fills .sum at once; it starts with sensible words, not empty.
- last: <footer class="foot"><div class="cols"><div>…<a href="#…">…</a></div>…</div><div class="word">Name</div></footer>

RULES
- Follow the plan. Seven to nine sections, every one built from a different part; the order tells a story.
- Photographs only as src="photo:1" to "photo:6", the ones in the plan, each once. No other pictures from outside, no emoji, no icons made of letters.
- ONE THING OF YOUR OWN: the plan's signature. Build it with your own <style> and one <script> at the end: something that works and belongs to this subject (choose a day and hour for a haircut, put an ice cream together and see the price, a route that draws itself, a countdown, a little calculator, before and after). Use chips, desk and sum (or sliders, or a drawing on canvas) in a section of its own; what else it needs is styled with var(--bg) var(--alt) var(--ink) var(--soft) var(--accent) var(--on) var(--line) var(--display) var(--r). Every name in your script once only; all of it works, also with a finger. Its own class names begin with my-.
- Otherwise no CSS of your own and no style attributes: never change fonts, colours, hero, nav or buttons.
- Words by someone who knows the trade: concrete, short, with warmth and a little wit. Headlines say something only this place could say; no "hoş geldiniz", no "kalite ve güven", no "geleceği keşfet", no invented customers, quotes, praise or numbers. Real dishes, real prices, real hours; what they did not tell you, invent plausibly.
- All in the language of the request, with perfect spelling. Sentence case.
- What it cannot do it does not claim: the form only says what happens next ("Seni arayacağız" is a claim; "Örnek form, henüz bir yere gitmiyor" is honest).
- No libraries, fetch, localStorage or outside links.`

const PLAN = `You are the art director of a website. Choose and decide; the builder follows you. Answer in exactly these lines, plain text, at most 300 words:
WORLD: one name from the list
COLOURS: one of that world's colour names
HERO: full, half, big, frame or collage
HEADLINE: the sentence on the first screen, 2 to 5 words in the language of the request, short enough to be huge, that nobody else could have
PHOTO 1: 2 or 3 plain English words for a photo library, the most beautiful thing of this subject (example: "espresso pouring cup")
PHOTO 2: …
(4 to 6 photos, all different: a place, a detail, hands at work, the thing itself; nothing abstract, no brand. Each line names the subject itself, so that nothing else can be found: for a florist "flower shop", "flower bouquet", "tulips vase", never "shop counter" or "market street")
SIGNATURE: the one thing visitors can do or play with here, how it works exactly, in two sentences
SECTIONS (headings in the language of the request): seven to nine, each: heading, which part (list, two, aside, strip, tiles, steps, facts, hours, ticker, wide, say, details, tabs, form), what is in it

The worlds:
${WORLD_LIST}
Never a section with what customers say: there are none yet. Do not take the first that comes to mind if a second fits as well: surprise, but fittingly.`

const GAME_PLAN = `You design small browser games that are fun at once. Before anyone writes it, decide. At most 180 words, plain text. The picture is 800 by 480, figures are emoji, controls are four directions plus one button or a finger.
PLAYER: which emoji, what they do every second, how it moves (speeds in pixels per second).
WANT and FEAR: what is collected, what hurts, which emoji, how often, how fast, what it gives.
LATER: what comes new after 15, 30 and 45 seconds.
SCENE: sky, night, space, sea, under, forest, city, desert, snow, candy, lava, road or a colour.
TWIST: one idea that makes it different from the usual game of this kind, easy to write.`

export type Kind = 'app' | 'game' | 'site'
const BARE = '<script>document.getElementById("iris-style")?.remove()</script>'
export const isSite = (html: string) => html.startsWith(BARE)
/** The page by itself, to keep or to put on the web. */
export const alone = (html: string, title: string) => `<!doctype html>\n<html lang="tr">\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${title.replace(/[<>&"]/g, '')}</title>\n<body>\n${html.replace(BARE, '')}\n</body>\n</html>\n`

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

const PIC = /(<img\b[^>]*?\ssrc=)(["'])(data:image\/[a-z]+;base64,[^"']+)\2/g
/** The page as the model wrote it: the design and the pictures taken out. Pictures keep their place and come back. */
export function bare(page: string) {
  const u = undress(page.replace(BARE, ''))
  const pics: string[] = []
  const html = (u?.html ?? page.replace(BARE, '')).replace(/<div class="credits">[\s\S]*?<\/div>\s*$/, '').replace(PIC, (_, at, q, data) => { pics.push(data); return `${at}${q}photo:${pics.length}${q}` })
  return { html, pics, credits: page.match(/<div class="credits">([\s\S]*?)<\/div>\s*$/)?.[1] ?? '', world: u?.world, colour: u?.colour }
}

async function buildSite(requestId: string, describe: string, before: string | undefined, talk: (system: string, content: string) => Promise<string>, write: (msgs: Msg[]) => Promise<string>, outside: boolean): Promise<string> {
  const id = `app-${crypto.randomUUID()}`
  const old = before ? bare(before) : null
  // What was made before there were designs is changed as it is.
  const loose = !!old && !old.world
  let [world, colour, plan, credits] = [old?.world ?? '', old?.colour ?? '', '', old?.credits ?? '']
  let pics: (string | undefined)[] = old?.pics ?? []
  if (!old) {
    // It has been seen to say it all twice.
    plan = await talk(PLAN, describe)
    const twice = plan.indexOf('WORLD:', 60)
    if (twice > 0) plan = plan.slice(0, twice)
    const line = (name: string) => plan.match(new RegExp(`^\\W*${name}\\W*:\\W*([\\w-]+)`, 'mi'))?.[1].toLowerCase() ?? ''
    world = Object.hasOwn(WORLDS, line('WORLD')) ? line('WORLD') : 'craft'
    colour = line('COLOURS')
    const wishes = [...plan.matchAll(/^\W*PHOTO \d\W*:\s*(.+)$/gim)].map((m) => m[1].replace(/[^\p{L}\p{N} -]/gu, '').trim()).filter(Boolean)
    const got = outside ? await photos(wishes, describe, { id: requestId, ...getState().settings }) : []
    pics = got.map((p) => p?.data)
    const by = [...new Set(got.flatMap((p) => (p ? [p.by] : [])))]
    credits = by.length ? `<p>${`Fotoğraflar, Wikimedia Commons: ${by.join(', ')}`.replace(/[<>&"]/g, '')}</p>` : ''
    const missing = got.flatMap((p, i) => (p ? [] : [i + 1]))
    if (!outside || !got.some(Boolean)) plan += '\n\nThere are NO photographs after all: use hero big without a figure, no img anywhere, and let type, lists and the signature carry the page.'
    else if (missing.length) plan += `\n\nThese photographs could not be had; do not use them: ${missing.join(', ')}. If photo 1 is one of them, put another in its place.`
  }
  const used = new Set<string>()
  const fill = (html: string) => (used.clear(), BARE) + (loose ? '' : dress(html, world, colour)).concat(loose ? html : '').replace(/(<img\b[^>]*?\ssrc=)(["'])photo:(\d)\2/g, (all, at, q, n) => (pics[n - 1] && !used.has(n) && used.add(n) ? `${at}${q}${pics[n - 1]}${q}` : all)) + (credits ? `\n<div class="credits">${credits}</div>` : '')
  const msgs: Msg[] = [{ role: 'user', content: old ? `This is the page as it is:\n\n${old.html}\n\nGive the whole of it again with this changed, the rest as it was:\n${describe}` : `Build this page:\n${describe}\n\nTHE PLAN\n${plan}` }]
  let wrong = ''
  for (let i = 0; i < 5; i++) {
    let html = ''
    try {
      html = readApp(await write(msgs))
      const page = fill(html)
      wrong = !loose && !/class="[^"]*\bhero\b/.test(html) ? 'the first screen is missing (a section with class hero)' : (html.match(/<section/g)?.length ?? 0) < 5 && !old ? 'it is too short: seven to nine sections' : ''
      if (!wrong) {
        await host.save(id, page)
        wrong = await tryOut(id, page)
        if (!wrong) return id
      }
    } catch (e) {
      wrong = e instanceof Error ? e.message : String(e)
      if (wrong === 'cancelled') throw e
    }
    msgs.splice(1, msgs.length, { role: 'assistant', content: html || 'nothing' }, { role: 'user', content: `${wrong}. Give the whole of it again, corrected.` })
  }
  throw new Error(`it did not work (${wrong})`)
}

export async function buildApp(requestId: string, describe: string, before?: string, kind: Kind = 'app', outside = true): Promise<string> {
  const { provider, model } = getState().settings
  if (before) kind = isSite(before) ? 'site' : /iris\.game\(/.test(before) ? 'game' : kind
  // Without musing: left to think, the model has been seen to muse for ten minutes.
  const talk = (system: string, content: string) => ask({ id: requestId, provider, model, quick: true, system, messages: [{ role: 'user', content }], tools: [], onUpdate: () => {} }).then((m) => textOf(m).replace(/<think>[\s\S]*?<\/think>/g, '').trim())
  const write = (system: string) => (messages: Msg[]) => ask({ id: requestId, provider, model, long: true, quick: true, system, messages, tools: [], onUpdate: () => {} }).then(textOf)
  if (kind === 'site') return buildSite(requestId, describe, before, talk, write(SITE), outside)
  const id = `app-${crypto.randomUUID()}`
  const plan = before || kind === 'app' ? '' : await talk(GAME_PLAN, describe)
  const msgs: Msg[] = [{ role: 'user', content: `${before ? `This is it as it is:\n\n${before}\n\nGive the whole of it again with this changed, the rest as it was:\n` : 'Build this:\n'}${describe}${plan ? `\n\nYOUR PLAN\n${plan}` : ''}${!before && kind === 'game' && /araba|yarış|trafik|\bcar\b|racing/i.test(describe) ? "\n\nBuild it seen from above: scene: 'road', G.car for every car (never the emoji 🚗), G.scroll for the speed, lanes and numbers as given." : ''}` }]
  let [wrong, good] = ['', '']
  for (let i = 0; i < 5; i++) {
    let html = ''
    try {
      html = readApp(await write(kind === 'game' ? GAME : BUILDER)(msgs))
      await host.save(id, html)
      wrong = await tryOut(id, html)
      // Once it runs, a thin one is made richer, once.
      if (!wrong && plan && !good && html.length < 4500) { good = html; wrong = 'It runs, but it is thin: put in everything from the plan, more kinds of things, something new after 15, 30 and 45 seconds, powers, combos, bursts and sounds, keep what works' }
      if (!wrong) return id
    } catch (e) {
      wrong = e instanceof Error ? e.message : String(e)
      if (wrong === 'cancelled') throw e
    }
    msgs.splice(1, msgs.length, { role: 'assistant', content: html || 'nothing' }, { role: 'user', content: `${wrong}. Give the whole of it again, corrected.` })
  }
  if (good) { await host.save(id, good); return id }
  throw new Error(`it did not work (${wrong})`)
}
