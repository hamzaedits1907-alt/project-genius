import { emitTo, listen } from '@tauri-apps/api/event'
import { useEffect, useRef, useState } from 'react'
import { shape } from './Aperture'
import { feed, type Feed } from './feed'
import { host, inApp } from './host'
import { HALF, Pet, type Mode, type Mood, type World } from './pet'
import './float.css'

const [W, H, SIZE] = [260, 230, 104]
/** Where the middle of its feet is in the drawing, which is 120 wide. */
const FOOT = { x: 60, y: 113 }
const UNIT = SIZE / 120

/** One moment of the body. Everything glides from one to the next, so no change of mind can tear it. */
type Pose = { sx: number; sy: number; tilt: number; roll: number; hop: number; armL: number; armR: number; legL: number; legR: number; stepL: number; stepR: number; eye: number; happy: number; pupil: number; smile: number; open: number; music: number; droop: number }
const REST: Pose = { sx: 1, sy: 1, tilt: 0, roll: 0, hop: 0, armL: 20, armR: -20, legL: 0, legR: 0, stepL: 0, stepR: 0, eye: 1, happy: 0, pupil: 0.5, smile: 0.55, open: 0, music: 0, droop: 0 }
const { sin, abs, max, min, PI } = Math

function pose(mode: Mode, t: number, p: Pet): Pose {
  const q = { ...REST }
  const breath = sin(t * 2.4)
  q.sy = 1 + breath * 0.018
  q.sx = 1 - breath * 0.014
  const walk = t * 9.5
  switch (mode) {
    case 'walk':
      Object.assign(q, { hop: abs(sin(walk)) * 3.5, tilt: p.face * 3 + sin(walk) * 3, legL: max(0, sin(walk)) * 7, legR: max(0, -sin(walk)) * 7, stepL: -Math.cos(walk) * 5 * p.face, stepR: Math.cos(walk) * 5 * p.face, armL: 20 + sin(walk) * 26, armR: -20 + sin(walk) * 26 })
      break
    case 'roll': Object.assign(q, { legL: 12, legR: 12, armL: 95, armR: -95, eye: 0.5, smile: 0.9, hop: -8 }); break
    case 'sit': Object.assign(q, { sy: 0.93 + breath * 0.02, sx: 1.05, hop: -6, stepL: -9, stepR: 9, legL: 1, legR: 1, armL: 8, armR: -8, smile: 0.7 }); break
    case 'look': Object.assign(q, { tilt: sin(t * 1.8) * 8, sy: 1.05, sx: 0.97, pupil: 0.85, armR: t > 1 && t < 3 ? -140 : -20, smile: 0.1 }); break
    case 'stretch': { const k = sin(min(t / 1.6, 1) * PI); Object.assign(q, { sy: 1 + k * 0.2, sx: 1 - k * 0.13, armL: 20 + k * 150, armR: -20 - k * 150, eye: 1 - k * 0.9, open: k * 0.8, smile: 0.2 }); break }
    case 'sneeze': Object.assign(q, t < 0.9 ? { tilt: -p.face * 9 * (t / 0.9), sy: 1 + t * 0.1, eye: max(0.1, 1 - t), open: t * 0.6, smile: -0.2 } : { tilt: p.face * 16, sy: 0.84, sx: 1.14, eye: 0.08, open: 0.2, smile: -0.4 }); break
    case 'sleep': { const s = sin(t * 1.3); Object.assign(q, { sy: 0.86 + s * 0.035, sx: 1.08 - s * 0.03, hop: -7, eye: 0.04, smile: 0.2, armL: 4, armR: -4, droop: 1, stepL: -8, stepR: 8 }); break }
    case 'wake': Object.assign(q, { sy: 1 + sin(min(t, 0.6) * 5) * 0.12, eye: min(1, t * 1.1), armL: 100, armR: -100, open: max(0, 0.7 - t) }); break
    case 'jump': Object.assign(q, { sy: 1.14, sx: 0.9, armL: 120, armR: -120, legL: -3, legR: -3, open: 0.35, smile: 0.9, pupil: 0.8 }); break
    case 'fall': Object.assign(q, { sy: 1.1, sx: 0.93, tilt: max(-24, min(24, p.vx / 45)), armL: 135 + sin(t * 26) * 18, armR: -135 - sin(t * 26) * 18, legL: sin(t * 20) * 4, legR: -sin(t * 20) * 4, pupil: 0.2, open: 0.7, smile: -0.1 }); break
    case 'land': { const k = max(0, 1 - t / 0.4) * (0.4 + p.hit * 0.6); Object.assign(q, { sy: 1 - k * 0.45, sx: 1 + k * 0.4, eye: k > 0.3 ? 0.2 : 1, armL: 60, armR: -60 }); break }
    case 'dizzy': Object.assign(q, { sy: 1 - max(0, 0.5 - t) * 0.8, sx: 1 + max(0, 0.5 - t) * 0.7, tilt: sin(t * 7) * 9 * max(0.2, 1 - t / 2.4), eye: 0.55, pupil: 0.12, smile: -0.5, armL: 45, armR: -45 }); break
    case 'held': Object.assign(q, { sy: 1.13, sx: 0.92, tilt: sin(t * 9) * 5, legL: sin(t * 13) * 6, legR: -sin(t * 13) * 6, stepL: sin(t * 11) * 4, stepR: -sin(t * 11) * 4, armL: 110 + sin(t * 12) * 22, armR: -110 - sin(t * 12) * 22, pupil: 0.25, open: 0.4, smile: 0.1 }); break
    case 'listen': Object.assign(q, { tilt: 7, sy: 1.04 + sin(t * 4) * 0.02, pupil: 0.95, armR: -150, smile: 0.4 }); break
    case 'wave': Object.assign(q, { armR: -140 + sin(t * 13) * 34, tilt: sin(t * 6.5) * 4, happy: t % 1.6 > 1 ? 1 : 0, smile: 1, open: 0.45, hop: abs(sin(t * 6.5)) * 4 }); break
    case 'think': Object.assign(q, { tilt: -p.face * 5 + sin(t * 1.4) * 2, pupil: 0.45 + 0.4 * sin(t * 4.2), armR: -128 + sin(t * 3) * 5, smile: -0.05, hop: abs(sin(t * 2.6)) * 1.5 }); break
    case 'dance': { const b = t * 6.6; Object.assign(q, { hop: abs(sin(b)) * 7, tilt: sin(b) * 11, sy: 1 - abs(Math.cos(b)) * 0.08, sx: 1 + abs(Math.cos(b)) * 0.07, armL: 70 + sin(b) * 60, armR: -70 + sin(b) * 60, legL: max(0, sin(b)) * 6, legR: max(0, -sin(b)) * 6, happy: 1, smile: 1, music: 1 }); break }
    case 'cheer': { const j = abs(sin(t * 5.2)); Object.assign(q, { hop: j * 22, sy: 0.92 + j * 0.16, sx: 1.08 - j * 0.14, armL: 150, armR: -150, legL: -j * 3, legR: -j * 3, happy: 1, smile: 1, open: 0.6 }); break }
    case 'pat': Object.assign(q, { tilt: sin(t * 5) * 6, sy: 0.95, sx: 1.04, happy: 1, smile: 1, armL: 34, armR: -34 }); break
  }
  return q
}

type Bit = { kind: 'ember' | 'dust' | 'z' | 'tune' | 'heart'; x: number; y: number; vx: number; vy: number; age: number; life: number; size: number; hue: number }

type Said = { title: string; body: string }

export function Little() {
  const root = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [said, setSaid] = useState<Said | null>(null)
  const [menu, setMenu] = useState(false)
  const [asleep, setAsleep] = useState(false)
  const shown = useRef({ said, menu })
  shown.current = { said, menu }
  const pet = useRef(new Pet()).current

  useEffect(() => {
    const dpr = () => devicePixelRatio || 1
    let world: World | null = inApp ? null : { l: 0, t: 0, r: innerWidth, b: innerHeight - 20, ledge: null }
    let cursor = { x: 0, y: 0 }
    let told = 0
    const mood: Mood = { busy: false, voice: false, music: false, note: false, night: false }
    let noteOver = 0
    let first = true
    let held: { id: number; dx: number; dy: number; x0: number; y0: number; at: number; far: boolean; trail: { x: number; y: number; at: number }[] } | null = null
    let clickTimer = 0
    const bits: Bit[] = []
    const cur: Pose = { ...REST }
    let [place, drawn, blink, nextBlink, sway, swayV, spin, lastX, spill] = ['', 0, 0, 2, 0, 0, 0, 0, 0]
    let solid = ''
    const $ = (id: string) => root.current!.querySelector(`[data-p="${id}"]`) as SVGElement

    const spawn = (kind: Bit['kind'], x: number, y: number, vx = 0, vy = 0, life = 1.2, size = 3) => { if (bits.length < 90) bits.push({ kind, x, y, vx, vy, age: 0, life, size, hue: 14 + Math.random() * 26 }) }
    const burst = (kind: Bit['kind'], n: number, x: number, y: number, force: number) => { for (let i = 0; i < n; i++) { const a = -PI * (0.1 + 0.8 * Math.random()); spawn(kind, x, y, Math.cos(a) * force * (0.4 + Math.random()), sin(a) * force * (0.4 + Math.random()), 0.6 + Math.random() * 0.8, 1.5 + Math.random() * 2.5) } }

    const offs = inApp ? [
      listen<{ cursor: [number, number]; front: number[] | null; area: number[] }>('desk', ({ payload: d }) => {
        told = performance.now()
        const k = dpr()
        const [l, t, r, b] = d.area.map((v) => v / k)
        cursor = { x: d.cursor[0] / k, y: d.cursor[1] / k }
        world = { l, t, r, b, ledge: d.front ? { l: d.front[0] / k + 8, t: d.front[1] / k, r: d.front[2] / k - 8 } : null }
      }),
      feed((f: Feed) => { mood.busy = f.busy || !!f.work; mood.voice = !!f.voice }),
      listen<{ playing: boolean } | null>('music', ({ payload }) => { mood.music = !!payload?.playing }),
      listen<Said>('note', ({ payload }) => { setSaid(payload); mood.note = true; noteOver = performance.now() + 9000 }),
    ] : []

    const local = () => { const w = world!; return { left: max(w.l, min(w.r - W, pet.x - W / 2)), top: max(w.t, min(w.b - H, pet.y - H)) } }

    const down = (e: PointerEvent) => {
      if (e.button !== 0 || !world) return
      const el = e.currentTarget as Element
      el.setPointerCapture(e.pointerId)
      setMenu(false)
      held = { id: e.pointerId, dx: e.screenX - pet.x, dy: e.screenY - pet.y, x0: e.screenX, y0: e.screenY, at: performance.now(), far: false, trail: [] }
    }
    let [rub, rubAt] = [0, 0]
    const move = (e: PointerEvent) => {
      const now = performance.now()
      if (!held) {
        if (now - rubAt > 500) rub = 0
        rubAt = now
        if ((rub += Math.hypot(e.movementX, e.movementY)) > 260) { rub = 0; pet.react(pet.mode === 'sleep' ? 'wake' : 'pat') }
        return
      }
      if (!(e.buttons & 1)) return up()
      if (!held.far && Math.hypot(e.screenX - held.x0, e.screenY - held.y0) > 6) { held.far = true; pet.grab() }
      if (!held.far) return
      held.trail.push({ x: e.screenX, y: e.screenY, at: now })
      while (held.trail.length > 2 && now - held.trail[0].at > 90) held.trail.shift()
      pet.drag(e.screenX - held.dx, e.screenY - held.dy)
    }
    const up = () => {
      if (!held) return
      const h = held
      held = null
      if (h.far) {
        const [a, b] = [h.trail[0], h.trail.at(-1)]
        const s = a && b ? (b.at - a.at) / 1000 : 0
        const fresh = b && performance.now() - b.at < 90
        pet.drop(fresh && s > 0.005 ? (b.x - a.x) / s : 0, fresh && s > 0.005 ? (b.y - a.y) / s : 0)
      } else if (clickTimer) { clearTimeout(clickTimer); clickTimer = 0; void host.showMain().catch(() => {}) }
      else clickTimer = window.setTimeout(() => {
        clickTimer = 0
        pet.react(pet.mode === 'sleep' ? 'wake' : 'cheer')
        if (shown.current.said) { setSaid(null); void host.showMain().catch(() => {}) } else void host.showQuick().catch(() => {})
      }, 240)
    }
    const body = root.current!.querySelector('.little-body') as HTMLElement
    const ctxMenu = (e: Event) => { e.preventDefault(); setMenu((m) => !m) }
    const handlers: [string, (e: never) => void][] = [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', up], ['lostpointercapture', up], ['contextmenu', ctxMenu]]
    for (const [n, f] of handlers) body.addEventListener(n, f as EventListener)
    const noMenu = (e: Event) => e.preventDefault()
    addEventListener('contextmenu', noMenu)

    const paint = (dt: number, now: number, ox: number, oy: number) => {
      const t = now / 1000
      const goal = pose(pet.mode, pet.t, pet)
      const k = 1 - Math.exp(-dt * (pet.mode === 'land' ? 34 : 16))
      for (const n of Object.keys(goal) as (keyof Pose)[]) cur[n] += (goal[n] - cur[n]) * k
      // Its flame swings behind every movement.
      const dx = pet.x - lastX
      lastX = pet.x
      swayV += (-sway * 120 - swayV * 9 - max(-400, min(400, dx / max(dt, 0.008))) * 1.4) * dt
      sway = max(-45, min(45, sway + swayV * dt))
      if (!Number.isFinite(sway + swayV)) sway = swayV = 0
      spin = pet.mode === 'roll' ? spin + (dx / 30) * (180 / PI) : 0
      if (t > nextBlink) { blink = t; nextBlink = t + 1.6 + Math.random() * 4.2 }
      const lid = max(0.06, min(1, cur.eye)) * (t - blink < 0.14 ? 0.1 : 1)
      // It watches the mouse.
      const [ex, ey] = [cursor.x - pet.x, cursor.y - (pet.y - 40)]
      const far = Math.hypot(ex, ey) || 1
      const gaze = pet.mode === 'walk' || pet.mode === 'roll' ? [pet.face * 4, 0] : pet.mode === 'look' ? [sin(pet.t * 1.8) * 5, -1] : pet.mode === 'think' ? [sin(t * 0.8) * 3, -4] : [(ex / far) * min(4.5, far / 40), (ey / far) * min(4, far / 40)]
      const faceX = pet.mode === 'walk' || pet.mode === 'roll' ? pet.face * 5 : gaze[0] * 0.8

      $('all').setAttribute('transform', `translate(${FOOT.x} ${FOOT.y - cur.hop}) rotate(${cur.tilt}) scale(${cur.sx} ${cur.sy}) translate(${-FOOT.x} ${-FOOT.y})`)
      $('ball').setAttribute('transform', `rotate(${spin} 60 76)`)
      $('tuft').setAttribute('transform', `rotate(${sway + sin(t * 3.1) * 3 + cur.droop * 34} 60 50) translate(60 50) scale(${1 + sin(t * 7) * 0.03} ${1 + sin(t * 8.3) * 0.06 - cur.droop * 0.3}) translate(-60 -50)`)
      $('armL').setAttribute('transform', `rotate(${cur.armL} 28 80)`)
      $('armR').setAttribute('transform', `rotate(${cur.armR} 92 80)`)
      $('legL').setAttribute('transform', `translate(${cur.stepL} ${-max(-4, cur.legL) + cur.hop * (['cheer', 'dance'].includes(pet.mode) ? 0 : 0.6)})`)
      $('legR').setAttribute('transform', `translate(${cur.stepR} ${-max(-4, cur.legR) + cur.hop * (['cheer', 'dance'].includes(pet.mode) ? 0 : 0.6)})`)
      $('face').setAttribute('transform', `translate(${faceX} ${gaze[1] * 0.4})`)
      const happy = cur.happy > 0.5
      $('eyes').setAttribute('opacity', happy ? '0' : '1')
      $('joy').setAttribute('opacity', happy ? '1' : '0')
      for (const [id, cx] of [['eyeL', 48], ['eyeR', 72]] as const) $(id).setAttribute('transform', `translate(${cx} 73) scale(1 ${lid})`)
      const hex = shape(max(0, min(1, cur.pupil)))
      for (const id of ['pupL', 'pupR']) { $(id).setAttribute('transform', `translate(${gaze[0]} ${gaze[1]}) scale(0.145) translate(-50 -50)`); $(id + 'h').setAttribute('points', hex.hex) }
      const [m, o] = [cur.smile * 6, max(0, cur.open) * 9]
      $('mouth').setAttribute('d', `M53 88 Q60 ${88 + m} 67 88 Q60 ${88 + m + o * 1.7} 53 88 Z`)
      $('phones').setAttribute('opacity', String(cur.music))
      const grounded = !['jump', 'fall', 'held'].includes(pet.mode)
      $('shadow').setAttribute('opacity', grounded ? String(0.34 - min(0.2, max(0, cur.hop) * 0.012)) : '0')
      const b = root.current!.querySelector('.little-body') as HTMLElement
      b.style.visibility = 'visible' // not before it has a shape
      b.style.transform = `translate(${ox - SIZE / 2}px, ${oy - 117.5 * UNIT}px)`
      const tip = root.current!.querySelector('.little-tip') as HTMLElement | null
      if (tip) { tip.style.left = `${max(4, min(W - tip.offsetWidth - 4, ox - tip.offsetWidth / 2))}px`; tip.style.bottom = `${min(H - tip.offsetHeight - 2, H - oy + SIZE - 8)}px` }
    }

    const sparkle = (dt: number, now: number, ox: number, oy: number) => {
      const c = canvas.current!
      const g = c.getContext('2d')!
      const k = dpr()
      if (c.width !== Math.round(W * k)) { c.width = Math.round(W * k); c.height = Math.round(H * k) }
      spill += dt
      const top = oy - 62
      if (spill > 0.14) {
        spill = 0
        const r = Math.random()
        if (pet.mode === 'sleep') { if (r < 0.1) spawn('z', ox + 18, top + 6, 9, -20, 2.4, 9 + r * 50) }
        else if (pet.mode === 'dance') { if (r < 0.4) spawn('tune', ox + (r < 0.2 ? -26 : 26), top + 12, (r - 0.2) * 60, -34, 1.6, 15) }
        else if (pet.mode === 'pat') { if (r < 0.5) spawn('heart', ox + (Math.random() - 0.5) * 50, top + 14, (Math.random() - 0.5) * 20, -38, 1.3, 13) }
        else if (pet.mode === 'cheer') burst('ember', 2, ox, top + 20, 110)
        else if (r < (pet.mode === 'walk' || pet.mode === 'roll' ? 0.35 : 0.14)) spawn('ember', ox + (Math.random() - 0.5) * 12, top + 6, (Math.random() - 0.5) * 14, -22 - r * 60, 1.3, 1.6)
        if (pet.mode === 'roll' || (pet.mode === 'walk' && r < 0.2)) spawn('dust', ox - pet.face * 18, oy - 3, -pet.face * 22, -10, 0.6, 3)
      }
      g.setTransform(k, 0, 0, k, 0, 0)
      g.clearRect(0, 0, W, H)
      if (pet.mode === 'think') for (let i = 0; i < 3; i++) {
        const a = now / 420 + (i * 2 * PI) / 3
        g.globalAlpha = 0.55 + 0.45 * sin(a)
        g.fillStyle = '#ffb45c'
        g.beginPath(); g.arc(ox + Math.cos(a) * 25, top - 2 + sin(a) * 6, 3.2 + sin(a) * 0.9, 0, 7); g.fill()
      }
      if (pet.mode === 'listen') for (let i = 0; i < 3; i++) {
        const a = (now / 900 + i / 3) % 1
        g.globalAlpha = (1 - a) * 0.8
        g.strokeStyle = '#ff9a52'
        g.lineWidth = 2
        for (const s of [0, PI]) { g.beginPath(); g.arc(ox, oy - 36, 32 + a * 26, s - 0.5, s + 0.5); g.stroke() }
      }
      if (pet.mode === 'dizzy') for (let i = 0; i < 4; i++) {
        const a = now / 260 + (i * PI) / 2
        g.globalAlpha = 0.9
        g.fillStyle = '#ffd08a'
        g.beginPath(); g.arc(ox + Math.cos(a) * 24, top + 2 + sin(a) * 7, 2.2, 0, 7); g.fill()
      }
      for (let i = bits.length - 1; i >= 0; i--) {
        const p = bits[i]
        p.age += dt
        if (p.age >= p.life) { bits.splice(i, 1); continue }
        p.x += p.vx * dt
        p.y += p.vy * dt
        if (p.kind === 'ember') { p.vy += 60 * dt; p.vx += sin(now / 160 + p.hue) * 26 * dt }
        const left = 1 - p.age / p.life
        g.globalAlpha = left
        if (p.kind === 'ember' || p.kind === 'dust') { g.fillStyle = p.kind === 'dust' ? '#b9a79b' : `hsl(${p.hue} 100% ${52 + left * 18}%)`; g.globalAlpha = p.kind === 'dust' ? left * 0.4 : left; g.beginPath(); g.arc(p.x, p.y, p.size * (p.kind === 'dust' ? 1.6 - left * 0.8 : left), 0, 7); g.fill(); continue }
        g.fillStyle = p.kind === 'heart' ? '#ff6b5e' : '#ffe2c4'
        g.strokeStyle = 'rgb(20 8 0 / 0.55)'
        g.lineWidth = 2.5
        g.font = `700 ${p.size * (0.6 + min(1, p.age * 2) * 0.4)}px "Bricolage Grotesque Variable", sans-serif`
        const s = { z: 'z', tune: '♪', heart: '♥' }[p.kind]
        const x = p.x + sin(p.age * 4) * 4
        g.strokeText(s, x, p.y)
        g.fillText(s, x, p.y)
      }
      g.globalAlpha = 1
    }

    let was: Mode = 'idle'
    let last = performance.now()
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick)
      // Asleep or standing around it needs fewer pictures.
      const gap = pet.mode === 'sleep' ? 60 : ['idle', 'sit', 'look', 'think'].includes(pet.mode) && !bits.length ? 28 : 0
      // Told nothing for a while: the window is hidden, behind a game or a film.
      if (!world || now - drawn < gap || (inApp && now - told > 5000)) return
      drawn = now
      const dt = min((now - last) / 1000, 0.05)
      last = now
      try {
        if (first) { first = false; pet.reset(world); pet.y = world.t + 130; pet.set('fall') }
        mood.night = [23, 0, 1, 2, 3, 4, 5].includes(new Date().getHours())
        if (mood.note && now > noteOver) { mood.note = false; if (!shown.current.menu) setSaid(null) }
        pet.step(dt, world, mood)
        const { left, top } = local()
        const k = dpr()
        const at = `${Math.round(left * k)} ${Math.round(top * k)}`
        if (at !== place) { place = at; const [x, y] = at.split(' ').map(Number); void host.floatMove(x, y).catch(() => {}) }
        const [px, py] = place.split(' ').map((v) => Number(v) / k)
        const [ox, oy] = inApp ? [pet.x - px, pet.y - py] : [W / 2, H]
        if (pet.mode !== was) {
          if ((pet.mode === 'land' || pet.mode === 'dizzy') && pet.hit > 0.1) burst('dust', 8, ox, oy - 4, 70)
          if (pet.mode === 'cheer') burst('ember', 18, ox, oy - 60, 150)
          if (pet.mode === 'dizzy') burst('ember', 14, ox, oy - 30, 170)
          setAsleep(pet.mode === 'sleep')
          was = pet.mode
        }
        if (pet.mode === 'sneeze' && pet.t > 0.9 && pet.t - dt <= 0.9) burst('ember', 22, ox + pet.face * 22, oy - 34, 190)
        paint(dt, now, ox, oy)
        sparkle(dt, now, ox, oy)
        // Which part of the little window is really there.
        const parts = held ? [[-9999, -9999, 9999, 9999]] : [[ox - HALF - 4, oy - 70, ox + HALF + 4, oy + 2], ...[...root.current!.querySelectorAll<HTMLElement>('.little-tip')].map((e) => [e.offsetLeft, e.offsetTop, e.offsetLeft + e.offsetWidth, e.offsetTop + e.offsetHeight])]
        const s = JSON.stringify(parts.map((p) => p.map((v) => Math.round(v * k))))
        if (s !== solid) { solid = s; void host.floatSolid(JSON.parse(s)).catch(() => {}) }
      } catch (e) {
        console.error('little', e)
        bits.length = 0
        Object.assign(cur, REST)
        pet.reset(world)
      }
    }
    let frame = requestAnimationFrame(tick)
    const beat = setInterval(() => { if (performance.now() - drawn < 4000 || !world) void host.floatAlive().catch(() => {}) }, 2000)
    if (import.meta.env.DEV) Object.assign(window, { pet, mood })
    return () => {
      cancelAnimationFrame(frame)
      clearInterval(beat)
      clearTimeout(clickTimer)
      for (const o of offs) void o.then((f) => f())
      for (const [n, f] of handlers) body.removeEventListener(n, f as EventListener)
      removeEventListener('contextmenu', noMenu)
    }
  }, [pet])

  const pick = (f: () => void) => () => { setMenu(false); f() }
  return (
    <div className="little" ref={root} style={{ width: W, height: H }}>
      <canvas ref={canvas} style={{ width: W, height: H }} />
      {menu ? (
        <div className="little-tip little-menu" role="menu">
          <button role="menuitem" onClick={pick(() => void host.showQuick())}>Bir şey sor</button>
          <button role="menuitem" onClick={pick(() => void host.showMain())}>Iris'i aç</button>
          <button role="menuitem" onClick={pick(() => pet.react(asleep ? 'wake' : 'sleep'))}>{asleep ? 'Uyan' : 'Uyu'}</button>
          <button role="menuitem" onClick={pick(() => void emitTo('main', 'float-hide', 'pet'))}>Gizle</button>
        </div>
      ) : said && <button className="little-tip little-said" key={said.title + said.body} onClick={() => { setSaid(null); void host.showMain() }}><b>{said.title}</b>{said.body}</button>}
      <div className="little-body" style={{ width: SIZE, height: SIZE, visibility: 'hidden' }}>
        <svg viewBox="0 0 120 120" width={SIZE} height={SIZE} aria-label="Iris">
          <defs>
            <radialGradient id="skin" cx="36%" cy="26%" r="82%"><stop offset="0" stopColor="#ffa066" /><stop offset="0.45" stopColor="#ff5b2e" /><stop offset="1" stopColor="#c8330c" /></radialGradient>
            <linearGradient id="flame" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stopColor="#ff5b2e" /><stop offset="0.5" stopColor="#ff8f3c" /><stop offset="1" stopColor="#ffd27a" /></linearGradient>
          </defs>
          <ellipse data-p="shadow" cx="60" cy="114" rx="27" ry="4" fill="#000" opacity="0.3" />
          <g data-p="all">
            <g data-p="legL"><path d="M49 102v7q0 4-5 4h-2q0-5 4-6" stroke="#7a1f06" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" fill="none" /></g>
            <g data-p="legR"><path d="M71 102v7q0 4 5 4h2q0-5-4-6" stroke="#7a1f06" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" fill="none" /></g>
            <g data-p="ball">
            <g data-p="tuft"><path d="M46 52C42 40 49 37 49 28c6 3 8 8 8 12 1-9 2-15 9-21-1 9 8 12 8 22 2-2 3-4 3-7 5 7 2 14-3 19Z" fill="url(#flame)" /><path d="M55 52c-2-7 3-8 4-15 5 5 8 9 6 16Z" fill="#ffe9b8" opacity="0.85" /></g>
            <g data-p="armL"><path d="M28 80v15" stroke="#d63d12" strokeWidth="9" strokeLinecap="round" /></g>
            <g data-p="armR"><path d="M92 80v15" stroke="#d63d12" strokeWidth="9" strokeLinecap="round" /></g>
              <path d="M60 42c21 0 34 15 34 34 0 20-14 32-34 32S26 96 26 76c0-19 13-34 34-34Z" fill="url(#skin)" />
              <ellipse cx="60" cy="97" rx="18" ry="8" fill="#ffb07a" opacity="0.28" />
              <ellipse cx="46" cy="53" rx="9" ry="4.5" fill="#fff" opacity="0.3" transform="rotate(-28 46 53)" />
              <g data-p="face">
                <ellipse cx="37" cy="85" rx="5.5" ry="3.2" fill="#ffc09a" opacity="0.5" />
                <ellipse cx="83" cy="85" rx="5.5" ry="3.2" fill="#ffc09a" opacity="0.5" />
                <g data-p="eyes">
                  {(['L', 'R'] as const).map((s) => (
                    <g data-p={`eye${s}`} key={s}>
                      <ellipse rx="9.5" ry="11.5" fill="#fff8f0" />
                      <g data-p={`pup${s}`}>
                        <circle cx="50" cy="50" r="46" fill="#2a0d02" />
                        <polygon data-p={`pup${s}h`} fill="#ff8a45" />
                        <circle cx="36" cy="32" r="13" fill="#fff" />
                      </g>
                    </g>
                  ))}
                </g>
                <g data-p="joy" opacity="0" fill="none" stroke="#2a0d02" strokeWidth="4" strokeLinecap="round"><path d="M40 75q8-10 16 0" /><path d="M64 75q8-10 16 0" /></g>
                <path data-p="mouth" d="M53 88Q60 92 67 88Z" fill="#5c1403" stroke="#2a0d02" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
              </g>
            </g>
            <g data-p="phones" opacity="0"><path d="M27 72C27 34 93 34 93 72" fill="none" stroke="#1a1a1c" strokeWidth="5" /><rect x="20" y="66" width="12" height="22" rx="6" fill="#1a1a1c" /><rect x="88" y="66" width="12" height="22" rx="6" fill="#1a1a1c" /></g>
          </g>
        </svg>
      </div>
    </div>
  )
}
