import { listen } from '@tauri-apps/api/event'
import { useEffect, useRef, useState } from 'react'
import { host, type Drawing } from './host'
import { Ink } from './visuals/Ink'

const STAYS = 25_000

/** A see-through window over the whole screen. Clicks go through it. */
export function Overlay() {
  const [drawing, setDrawing] = useState<Drawing & { key: number }>()
  const timer = useRef(0)
  useEffect(() => {
    const take = async () => {
      const all = await host.takeDrawings()
      if (!all.length) return
      clearTimeout(timer.current)
      setDrawing({ marks: all.flatMap((d) => d.marks), key: Date.now() })
    }
    const on = listen('drawing', () => void take())
    const off = listen('clear', () => { clearTimeout(timer.current); setDrawing(undefined) })
    void Promise.all([on, off]).then(take) // the first drawing came before this window was listening
    return () => { void on.then((f) => f()); void off.then((f) => f()) }
  }, [])
  if (!drawing) return null
  return <Ink key={drawing.key} marks={drawing.marks} width={innerWidth} height={innerHeight} onDone={() => { clearTimeout(timer.current); timer.current = window.setTimeout(() => void host.clearScreen(), STAYS) }} />
}
