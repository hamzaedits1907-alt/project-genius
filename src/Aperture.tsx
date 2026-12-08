import { useEffect, useRef } from 'react'

const point = (i: number, r: number, turn: number) => [50 + r * Math.cos((i * Math.PI) / 3 + turn), 50 + r * Math.sin((i * Math.PI) / 3 + turn)]

export function shape(open: number) {
  const r = 3 + open * 27
  const turn = 0.2 + open * 0.9
  const hex = Array.from({ length: 6 }, (_, i) => point(i, r, turn))
  const ends = hex.map((a, i) => {
    const b = hex[(i + 1) % 6]
    const L = Math.hypot(b[0] - a[0], b[1] - a[1])
    return `${a[0] + ((b[0] - a[0]) / L) * 300} ${a[1] + ((b[1] - a[1]) / L) * 300}`
  })
  const points = hex.map((p) => p.join(' '))
  return { points, ends, hex: points.join(' '), seams: points.map((p, i) => `M${p}L${ends[i]}`).join('') }
}

/** The Iris mark: a camera diaphragm. It narrows and widens while Iris is thinking. */
export function Aperture({ size = 24, open = 0.5, busy = false }: { size?: number; open?: number; busy?: boolean }) {
  const hex = useRef<SVGPolygonElement>(null)
  const seams = useRef<SVGPathElement>(null)
  const at = useRef(open)
  const id = useRef('a' + Math.random().toString(36).slice(2)).current
  const first = useRef(shape(open)).current

  useEffect(() => {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    if (still) at.current = open
    let frame = requestAnimationFrame(function tick(now) {
      const goal = busy && !still ? 0.45 + 0.4 * Math.sin(now / 420) : open
      at.current += (goal - at.current) * 0.12
      const s = shape(at.current)
      hex.current?.setAttribute('points', s.hex)
      seams.current?.setAttribute('d', s.seams)
      if ((busy && !still) || Math.abs(goal - at.current) > 0.002) frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [open, busy])

  return (
    <svg className="aperture" width={size} height={size} viewBox="0 0 100 100" aria-hidden>
      <mask id={id}>
        <circle cx="50" cy="50" r="46" fill="#fff" />
        <polygon ref={hex} points={first.hex} fill="#000" />
        <path ref={seams} d={first.seams} stroke="#000" strokeWidth={size > 80 ? 2.2 : 5} />
      </mask>
      <rect width="100" height="100" fill="currentColor" mask={`url(#${id})`} />
    </svg>
  )
}
