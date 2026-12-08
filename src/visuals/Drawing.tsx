import katex from 'katex'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { placeWords, readArt, type Art, type Rect } from './artist'

const SHAPES = 'path,rect,circle,ellipse,line,polygon,polyline,.sym'
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** The shapes that are drawn one after another: not the pieces inside a ready-made thing or a definition. */
const pieces = (root: Element) => [...root.querySelectorAll<SVGGraphicsElement>(SHAPES)].filter((e) => !e.closest('defs,clipPath,mask,marker') && !e.parentElement!.closest('.sym'))

/** What is wrong with a drawing that only shows once it is laid out. Empty when all is well. */
export function faults(art: Art): string {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', art.box.join(' '))
  svg.setAttribute('style', 'position:absolute;visibility:hidden;width:800px')
  svg.innerHTML = art.svg
  document.body.append(svg)
  const frame = svg.getBoundingClientRect()
  const lost = pieces(svg).filter((e) => {
    const r = e.getBoundingClientRect()
    const [x, y] = [r.x + r.width / 2 - frame.x, r.y + r.height / 2 - frame.y]
    return x < 0 || y < 0 || x > frame.width || y > frame.height
  }).length
  svg.remove()
  return lost ? `${lost} shapes lie outside the canvas.` : ''
}

export function Drawing({ title, source }: { title?: string; source: string }) {
  const art = useMemo(() => { try { return readArt(source) } catch { return null } }, [source])
  const board = useRef<HTMLDivElement>(null)
  const svg = useRef<SVGSVGElement>(null)
  const [spots, setSpots] = useState<{ rects: Rect[]; k: number; fit: string }>()
  const [again, setAgain] = useState(0)
  const [, , W, H] = art?.box ?? [0, 0, 800, 480]

  useLayoutEffect(() => {
    if (!art) return
    const box = board.current!
    const layout = () => {
      const k = box.clientWidth / W
      if (!k) return
      const at = svg.current!.getBoundingClientRect()
      // Words keep off things, but a sky or a beam of light is not a thing.
      const busy = pieces(svg.current!).map((e) => e.getBoundingClientRect()).filter((r) => r.width * r.height < at.width * at.height * 0.2 && r.width * r.height > 60).map((r) => ({ x: r.x - at.x, y: r.y - at.y, w: r.width, h: r.height }))
      const sizes = [...box.querySelectorAll<HTMLElement>('.word')].map((e) => ({ w: e.offsetWidth, h: e.offsetHeight }))
      setSpots({ rects: placeWords(art.words.map((w) => ({ x: w.x * k, y: w.y * k })), sizes, box.clientWidth, H * k, busy), k, fit: '' })
    }
    layout()
    void document.fonts?.ready.then(layout)
    const ro = new ResizeObserver(layout)
    ro.observe(box)
    return () => ro.disconnect()
  }, [art, W, H])

  useLayoutEffect(() => {
    if (!art || still()) return
    const all = pieces(svg.current!)
    const gap = Math.min(140, 2600 / (all.length || 1))
    const runs = all.map((e, i) => {
      const opts = { duration: 520, delay: i * gap, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'backwards' as const }
      const L = e instanceof SVGGeometryElement && getComputedStyle(e).fill === 'none' && !e.getAttribute('stroke-dasharray') ? e.getTotalLength() : 0
      return L ? e.animate([{ strokeDasharray: `${L} ${L}`, strokeDashoffset: L, opacity: 0 }, { opacity: getComputedStyle(e).opacity, offset: 0.05 }, { strokeDasharray: `${L} ${L}`, strokeDashoffset: 0 }], { ...opts, duration: 800 }) : e.animate([{ opacity: 0, translate: '0 6px' }, {}], opts)
    })
    return () => runs.forEach((r) => r.cancel())
  }, [art, again])

  if (!art) return <p className="did bad">Çizim okunamadı.</p>
  return (
    <figure className="visual">
      <figcaption><span>{title}</span><button onClick={() => setAgain(again + 1)}>Yeniden çiz</button></figcaption>
      <div className="art" ref={board} role="img" aria-label={[title, ...art.words.map((w) => w.text)].filter(Boolean).join(', ')} style={{ aspectRatio: `${W} / ${H}` }}>
        <svg ref={svg} viewBox={art.box.join(' ')} dangerouslySetInnerHTML={{ __html: art.svg }} />
        {spots && (
          <svg className="leads" viewBox={`0 0 ${W} ${H}`}>
            {art.words.map((w, i) => {
              const r = spots.rects[i]
              if (!r) return null
              const [x, y] = [w.x * spots.k, w.y * spots.k]
              const ex = Math.min(Math.max(x, r.x), r.x + r.w), ey = Math.min(Math.max(y, r.y), r.y + r.h)
              if (Math.hypot(ex - x, ey - y) < 16) return null
              return <g key={i}><line x1={w.x} y1={w.y} x2={ex / spots.k} y2={ey / spots.k} /><circle cx={w.x} cy={w.y} r={3.5} /></g>
            })}
          </svg>
        )}
        {art.words.map((w, i) => {
          const r = spots?.rects[i]
          const math = w.text.match(/^\$(.+)\$$/)?.[1]
          const style = { left: r?.x ?? 0, top: r?.y ?? 0, visibility: r ? ('visible' as const) : ('hidden' as const) }
          return math ? <span key={i} className="word" style={style} dangerouslySetInnerHTML={{ __html: katex.renderToString(math, { throwOnError: false }) }} /> : <span key={i} className="word" style={style}>{w.text}</span>
        })}
      </div>
    </figure>
  )
}
