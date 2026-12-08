import { useEffect, useRef, useState } from 'react'
import { shape } from './Aperture'

const HOLD = 900
const OPEN = 1150
const SHADES = ['#171718', '#1d1d1f', '#222224', '#1e1e20', '#161617', '#121213']

const hello = (name: string, h = new Date().getHours()) => `${h < 5 ? 'İyi geceler' : h < 12 ? 'Günaydın' : h < 18 ? 'Selam' : 'İyi akşamlar'}${name ? `, ${name}` : ''}`

/** The opening shot: a closed diaphragm with light behind it, which opens onto the app. Never in the way of a click. */
export function Shutter({ name }: { name: string }) {
  const [over, setOver] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  const blades = useRef<SVGGElement>(null)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (over) return
    let start = 0
    let frame = requestAnimationFrame(function tick(now) {
      start ||= now
      const t = now - start
      const k = Math.min(Math.max((t - HOLD) / OPEN, 0), 1)
      // Draws back a little before it lets go.
      const open = t < HOLD ? 0.02 + 0.14 * Math.sin(Math.min(t / HOLD, 1) * Math.PI) : 0.02 + 4.2 * k * k * k * (k * (6 * k - 15) + 10)
      const { points, ends } = shape(open)
      const kids = blades.current?.children
      if (kids) for (let i = 0; i < 6; i++) kids[i].setAttribute('points', `${points[i]} ${ends[(i + 5) % 6]} ${ends[i]}`)
      box.current?.style.setProperty('--open', String(k))
      if (k < 1) frame = requestAnimationFrame(tick)
      else setOver(true)
    })
    return () => cancelAnimationFrame(frame)
  }, [over])
  if (over) return null
  return (
    <div className="shutter" ref={box} aria-hidden>
      <i />
      <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice"><g ref={blades}>{SHADES.map((c) => <polygon key={c} fill={c} />)}</g></svg>
      <p>{hello(name)}</p>
    </div>
  )
}
