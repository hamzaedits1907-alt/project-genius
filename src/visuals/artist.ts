// Free drawing. The thinking model only says what it wants; a separate call with its own short
// prompt draws it, and Iris itself puts the words where they can be read.
import DOMPurify from 'dompurify'
import { SYMBOLS, placeSymbols } from './symbols'

export const ARTIST = `You are an illustrator. You answer with one SVG and nothing else.

Work like this:
1. Inside the svg, first a comment <!-- --> with your plan in a few lines: which ready-made things you use, then all objects, and for each its exact box (left, top, right, bottom). Check there that nothing overlaps that should not, that things which must line up share the same centre, and that it is factually right: what is in front of what, what is bigger, which way light, water or force goes.
2. Then draw it, background first.

Canvas: viewBox="0 0 800 480", on near-black #0a0a0b (do not draw a background unless the place matters: sky, ground, water). Keep 30 units free at every edge. Fill the canvas: the main things are large.

Everything else: simple clean shapes with rounded joins. Colours: #ff5b2e orange, #ffb02e yellow, #7db4ff blue, #4fb377 green, #e5484d red, #a06bd6 violet, #f3f1ec white, #8b94a1 grey. Fill solid shapes, give them a darker side for depth, use linearGradient or low opacity for beams, shadows and fields.
Animals, people, characters, vehicles, when somebody just wants them drawn: a charming flat illustration like a good sticker. The subject fills 380 of the 480 units in height, in the middle. One body colour (never black or near-black, the board is black), a darker shade of it for what lies behind, a lighter one for belly and face. Build from a few large overlapping filled <path> and <ellipse> in this order: tail and far limbs, body, near limbs, head, ears, face. Every part overlaps its neighbour by at least 20 units, so nothing floats and no head hangs in the air; both halves are symmetric around one x. Curves with C and Q, no straight sticks for legs: limbs are rounded shapes at least 40 wide. Eyes large, with a white glint. Behind it one big soft circle in a muted colour, below it a flat ellipse as shadow. No words.

Arrows: <path d="M100 100L200 100" stroke="#f3f1ec" stroke-width="4" marker-end="url(#arrow)"/>. The marker exists already.

Words: every important thing gets ONE <text x y> with a short name in the person's language, at the middle of the thing it names. Give no font size. The words are moved to a free place and joined to their thing with a thin line for you. No title, no paragraphs, no legend. Formulas as <text>$E=mc^2$</text>.
No script, style, image, foreignObject or animation.

Example for "Ay'ın Dünya etrafında dönmesi":
<svg viewBox="0 0 800 480" xmlns="http://www.w3.org/2000/svg"><!-- Earth: centre 400,240, size 160, box 320,160,480,320. Orbit: ellipse centre 400,240 rx 290 ry 150. Moon on the orbit at the right end: centre 690,240, size 64, box 658,208,722,272. Arrow along the top of the orbit, moving left. Nothing overlaps. --><ellipse cx="400" cy="240" rx="290" ry="150" fill="none" stroke="#8b94a1" stroke-width="3" stroke-dasharray="4 12" stroke-linecap="round"/><use href="#earth" x="320" y="160" width="160" height="160"/><use href="#moon" x="658" y="208" width="64" height="64"/><path d="M470 95Q430 89 380 90" stroke="#ffb02e" stroke-width="5" fill="none" marker-end="url(#arrow)"/><text x="400" y="240">Dünya</text><text x="690" y="240">Ay</text><text x="420" y="92">Ay'ın yönü</text></svg>`

/** Said last, right next to the request: in the long text above, models overlook it. */
export const artRequest = (what: string, language: string, before?: string) => `${before ? `Here is the drawing as it is now:
${before}

Change it, keep everything else exactly as it is: ` : 'Draw: '}${what}

Write the words in ${language}. These things are ready-made and look much better than what you could draw: ${Object.keys(SYMBOLS).join(', ')}. If the drawing contains one of them, you MUST place it with <use href="#name" x="" y="" width="" height=""/> (x and y its top left corner, square, its picture fills the box) and not draw it yourself. Draw yourself only what is not in the list, big and simple. In a diagram make the main things 120 to 220 units large. Outdoors, draw the ground and stand things on it: the bottom of the box is where they stand.`

export type Word = { x: number; y: number; text: string }
export type Art = { svg: string; words: Word[]; box: [number, number, number, number] }

const DEFS = '<defs><marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="context-stroke"/></marker></defs>'

const purify = DOMPurify()
// A drawing may point at its own gradients, never at an address.
purify.addHook?.('uponSanitizeAttribute', (_n, a) => {
  if (/url\s*\(/i.test(a.attrValue) && !/^\s*url\(\s*["']?#[\w-]+["']?\s*\)\s*$/i.test(a.attrValue)) a.keepAttr = false
})

/** From whatever a model wrote to a clean drawing and its words. Throws when there is no drawing in it. */
export function readArt(raw: string): Art {
  let src = raw.match(/<svg[\s\S]*/i)?.[0] ?? ''
  src = src.replace(/<!--[\s\S]*?(-->|$)/g, '').replace(/<\/svg>[\s\S]*$/i, '</svg>')
  if (!src) throw new Error('no drawing')
  if (!/<\/svg>\s*$/i.test(src)) src = src.replace(/<[^>]*$/, '') + '</svg>' // cut off: keep what is there
  src = src.replace(/&(?!#?\w+;)/g, '&amp;')
  const clean = purify.sanitize(placeSymbols(src), { USE_PROFILES: { svg: true, svgFilters: true }, FORBID_TAGS: ['style', 'image', 'script', 'foreignObject', 'a', 'animate', 'animateTransform', 'animateMotion', 'set'], FORBID_ATTR: ['style', 'class', 'href', 'xlink:href'] })
  const doc = new DOMParser().parseFromString(clean, 'text/html')
  const root = doc.querySelector('svg')
  if (!root) throw new Error('no drawing')
  const view = (root.getAttribute('viewBox') ?? '').split(/[\s,]+/).map(Number)
  const box = (view.length === 4 && view.every(Number.isFinite) && view[2] > 0 && view[3] > 0 ? view : [0, 0, 800, 480]) as Art['box']

  const words: Word[] = []
  // Models forget that an open line is filled black unless told otherwise.
  for (const e of root.querySelectorAll('[stroke]:not([fill])')) if (!e.closest('g[fill]') && !/z\s*$/i.test(e.getAttribute('d') ?? '')) e.setAttribute('fill', 'none')
  for (const t of root.querySelectorAll('text')) {
    const text = (t.textContent ?? '').replace(/\s+/g, ' ').trim()
    let [x, y] = [Number(t.getAttribute('x') ?? t.querySelector('tspan')?.getAttribute('x')), Number(t.getAttribute('y') ?? t.querySelector('tspan')?.getAttribute('y'))]
    // Moved groups: add up plain translations, the only ones models use around words.
    for (let e: Element | null = t; e && e !== root; e = e.parentElement) {
      const m = e.getAttribute('transform')?.match(/translate\(\s*([-\d.]+)[\s,]*([-\d.]*)/)
      if (m) { x += Number(m[1]) || 0; y += Number(m[2]) || 0 }
    }
    t.remove()
    if (text && text.length < 90 && Number.isFinite(x) && Number.isFinite(y) && !words.some((w) => w.text === text)) words.push({ x: x - box[0], y: y - box[1], text })
  }
  if (!root.querySelector('path,rect,circle,ellipse,line,polygon,polyline')) throw new Error('empty drawing')
  return { svg: DEFS + root.innerHTML, words: words.slice(0, 18), box }
}

export type Size = { w: number; h: number }
export type Rect = { x: number; y: number; w: number; h: number }
const hit = (a: Rect, b: Rect, gap = 4) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap

/** Finds each word a place near its thing: on the board, off the things in `busy`, clear of the other words. */
export function placeWords(anchors: { x: number; y: number }[], sizes: Size[], W: number, H: number, busy: Rect[] = []): Rect[] {
  const placed: Rect[] = []
  const order = anchors.map((_, i) => i).sort((a, b) => sizes[b].w - sizes[a].w)
  const out: Rect[] = []
  for (const i of order) {
    const { w, h } = sizes[i]
    let best: Rect | undefined
    let cost = Infinity
    for (let d = 0; d <= 260; d += 13)
      for (let k = 0; k < (d ? 16 : 1); k++) {
        const t = (k / 16) * Math.PI * 2 + Math.PI / 2
        const r = { x: anchors[i].x + Math.cos(t) * (d + (w / 2) * Math.abs(Math.cos(t))) - w / 2, y: anchors[i].y + Math.sin(t) * d - h / 2, w, h }
        r.x = Math.min(Math.max(r.x, 6), Math.max(W - w - 6, 6))
        r.y = Math.min(Math.max(r.y, 6), Math.max(H - h - 6, 6))
        let c = d
        for (const p of placed) if (hit(r, p)) c += 4000
        for (const b of busy) {
          const ox = Math.min(r.x + r.w, b.x + b.w) - Math.max(r.x, b.x), oy = Math.min(r.y + r.h, b.y + b.h) - Math.max(r.y, b.y)
          if (ox > 0 && oy > 0) c += 40 + (ox * oy * 160) / (w * h)
        }
        if (c < cost) { cost = c; best = r }
      }
    placed.push(best!)
    out[i] = best!
  }
  return out
}
