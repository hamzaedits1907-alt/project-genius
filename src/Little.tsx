import { listen } from '@tauri-apps/api/event'
import { AppWindow, Languages, Layers, Mic, MousePointerClick, MoreHorizontal, PenLine, ScanText, Timer } from 'lucide-react'
import { useEffect, useRef, useState, type DragEvent } from 'react'
import { shape } from './Aperture'
import { Body } from './Body'
import { feed, NO_FEED, please, type Feed } from './feed'
import { deeds, readGiven, type Given } from './files'
import { host, inApp } from './host'
import { HALF, Pet, type Mode, type Mood, type World } from './pet'
import './float.css'

const [W, H, SIZE] = [300, 340, 104]
/** Where the middle of its feet is in the drawing, which is 120 wide. */
const FOOT = { x: 60, y: 113 }
const UNIT = SIZE / 120

/** One moment of the body. Everything glides from one to the next, so no change of mind can tear it. */
type Pose = { sx: number; sy: number; tilt: number; roll: number; hop: number; armL: number; armR: number; legL: number; legR: number; stepL: number; stepR: number; eye: number; happy: number; pupil: number; smile: number; open: number; music: number; droop: number; book: number }
const REST: Pose = { sx: 1, sy: 1, tilt: 0, roll: 0, hop: 0, armL: 20, armR: -20, legL: 0, legR: 0, stepL: 0, stepR: 0, eye: 1, happy: 0, pupil: 0.5, smile: 0.55, open: 0, music: 0, droop: 0, book: 0 }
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
    case 'fly': Object.assign(q, { tilt: p.face * 14, sy: 1.06, sx: 0.96, armL: 120 + sin(t * 18) * 30, armR: -120 - sin(t * 18) * 30, legL: -4, legR: -4, stepL: -p.face * 4, stepR: -p.face * 4, smile: 0.8, pupil: 0.8 }); break
    case 'point': { const j = sin(t * 5) * 6; Object.assign(q, { hop: sin(t * 2.2) * 4, tilt: p.face * 6, [p.face > 0 ? 'armR' : 'armL']: p.face * (-92 + j), smile: 0.9, open: 0.25, legL: -3, legR: -3, happy: t % 5 > 4.2 ? 1 : 0 }); break }
    case 'read': Object.assign(q, { sy: 0.94 + breath * 0.02, sx: 1.04, hop: -6, stepL: -9, stepR: 9, armL: -28, armR: 28, book: 1, smile: 0.4, pupil: 0.6, eye: 0.85 }); break
    case 'eat': { const c = t < 0.35 ? 1 : abs(sin(t * 11)); Object.assign(q, { open: t < 0.35 ? 1.5 : c * 0.8, sy: 0.96 + c * 0.07, sx: 1.06 - c * 0.06, armL: -40, armR: 40, happy: t > 1.5 ? 1 : 0, smile: 0.7 }); break }
    case 'pat': Object.assign(q, { tilt: sin(t * 5) * 6, sy: 0.95, sx: 1.04, happy: 1, smile: 1, armL: 34, armR: -34 }); break
  }
  return q
}

type Bit = { kind: 'ember' | 'dust' | 'z' | 'tune' | 'heart'; x: number; y: number; vx: number; vy: number; age: number; life: number; size: number; hue: number }

type Said = { title: string; body: string }
/** What is open above it. */
type Panel = { kind: 'menu' } | { kind: 'more' } | { kind: 'text'; text: string; from: 'selected' | 'copied' | null } | { kind: 'given'; given: Given } | { kind: 'wrong'; text: string } | { kind: 'guest' | 'home' }
/** There is no typing in this window, so a few answers are ready. */
const ANSWERS = ['Teşekkür ederim', 'Seni seviyorum', 'Sonra yazarım', 'Tamam']

const WITH_TEXT: [string, string][] = [['Açıkla', 'Bu yazıyı bana basitçe açıkla.'], ['Çevir', 'Bu yazıyı çevir: Türkçeyse İngilizceye, değilse Türkçeye. Sadece çeviriyi yaz.'], ['Özetle', 'Bu yazıyı birkaç cümlede özetle.'], ['Düzelt', 'Bu yazının yazım ve anlatım hatalarını düzelt, dilini değiştirme. Sadece düzeltilmiş hâlini yaz.']]

export function Little() {
  const root = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [said, setSaid] = useState<Said | null>(null)
  const [panel, setPanel] = useState<Panel | null>(null)
  const [f, setF] = useState(NO_FEED)
  const wear = f.wear
  const [asleep, setAsleep] = useState(false)
  const shown = useRef({ said, panel, hungry: false, party: 0, guest: false })
  Object.assign(shown.current, { said, panel })
  const pet = useRef(new Pet()).current
  // The guest stays in the picture a moment longer: it has to walk out.
  const [guest, setGuest] = useState<Feed['guest']>(null)
  const here = f.guest?.id
  useEffect(() => {
    if (!f.guest) { setPanel((p) => (p?.kind === 'guest' ? null : p)); const t = setTimeout(() => setGuest(null), 6000); return () => clearTimeout(t) }
    setGuest(f.guest)
    shown.current.party = performance.now() + 5000
    setPanel({ kind: 'guest' })
  }, [here])
  shown.current.guest = !!guest
  const homeId = f.home?.id
  useEffect(() => { pet.away = f.away }, [pet, f.away])
  useEffect(() => { if (!homeId) return setPanel((p) => (p?.kind === 'home' ? null : p)); const t = setTimeout(() => setPanel({ kind: 'home' }), 2500); return () => clearTimeout(t) }, [homeId])
  const party = () => { shown.current.party = performance.now() + 4000 }

  useEffect(() => {
    const dpr = () => devicePixelRatio || 1
    let world: World | null = inApp ? null : { l: 0, t: 0, r: innerWidth, b: innerHeight - 20, ledge: null }
    let cursor = { x: 0, y: 0 }
    let told = 0
    const mood: Mood = { busy: false, voice: false, music: false, note: false, night: false, focus: false, hold: false }
    let noteOver = 0
    let music = false
    let side = 1
    let first = true
    let held: { id: number; dx: number; dy: number; x0: number; y0: number; at: number; far: boolean; trail: { x: number; y: number; at: number }[] } | null = null
    let clickTimer = 0
    const bits: Bit[] = []
    const cur: Pose = { ...REST }
    let [place, drawn, blink, nextBlink, sway, swayV, spin, lastX, spill] = ['', 0, 0, 2, 0, 0, 0, 0, 0]
    let solid = ''
    const $ = (id: string) => root.current!.querySelector(`.little-body [data-p="${id}"]`) as SVGElement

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
      listen<number[][]>('guide', ({ payload }) => { if (world) { const k = dpr(); pet.lead(payload.map((s) => s.map((v) => v / k)), world); if (payload.length) setPanel(null) } }),
      feed((f: Feed) => { setF(f); mood.focus = !!f.focus && !f.focus.timer; mood.busy = f.busy || !!f.work; mood.voice = !!f.voice }),
      listen<{ playing: boolean } | null>('music', ({ payload }) => { music = !!payload?.playing }),
      listen<Said>('note', ({ payload }) => { setSaid(payload); mood.note = true; noteOver = performance.now() + 9000 }),
    ] : []

    const local = () => { const w = world!; return { left: max(w.l, min(w.r - W, pet.x - W / 2)), top: max(w.t, min(w.b - H, pet.y - H)) } }

    const down = (e: PointerEvent) => {
      if (e.button !== 0 || !world) return
      const el = e.currentTarget as Element
      el.setPointerCapture(e.pointerId)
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
      if (!held.far && Math.hypot(e.screenX - held.x0, e.screenY - held.y0) > 6) { held.far = true; setPanel(null); pet.grab() }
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
        if (pet.mode === 'sleep') pet.react('wake')
        if (shown.current.said) { setSaid(null); void host.showMain().catch(() => {}) } else setPanel((p) => (p ? null : { kind: 'menu' }))
      }, 240)
    }
    const body = root.current!.querySelector('.little-body') as HTMLElement
    const ctxMenu = (e: Event) => { e.preventDefault(); setPanel((p) => (p?.kind === 'more' ? null : { kind: 'more' })) }
    const handlers: [string, (e: never) => void][] = [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', up], ['lostpointercapture', up], ['contextmenu', ctxMenu]]
    for (const [n, f] of handlers) body.addEventListener(n, f as EventListener)
    const noMenu = (e: Event) => e.preventDefault()
    addEventListener('contextmenu', noMenu)

    const paint = (dt: number, now: number, ox: number, oy: number) => {
      const t = now / 1000
      const goal = pose(pet.mode, pet.t, pet)
      if (shown.current.hungry) Object.assign(goal, { open: 1.3, pupil: 0.95, eye: 1.1, armL: 110, armR: -110, happy: 0 })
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
      const gaze = pet.mode === 'walk' || pet.mode === 'roll' ? [pet.face * 4, 0] : pet.mode === 'look' ? [sin(pet.t * 1.8) * 5, -1] : pet.mode === 'think' ? [sin(t * 0.8) * 3, -4] : pet.mode === 'read' ? [sin(t * 1.1) * 3.5, 4.5] : pet.mode === 'fly' || pet.mode === 'point' ? [pet.face * 4.5, -1] : [(ex / far) * min(4.5, far / 40), (ey / far) * min(4, far / 40)]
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
      $('book').setAttribute('opacity', String(cur.book))
      $('specs')?.setAttribute('opacity', String(cur.book))
      $('phones').setAttribute('opacity', String(cur.music))
      const grounded = !['jump', 'fall', 'held', 'fly', 'point'].includes(pet.mode)
      $('shadow').setAttribute('opacity', grounded ? String(0.34 - min(0.2, max(0, cur.hop) * 0.012)) : '0')
      const b = root.current!.querySelector('.little-body') as HTMLElement
      b.style.visibility = 'visible' // not before it has a shape
      b.style.transform = `translate(${ox - SIZE / 2}px, ${oy - 117.5 * UNIT}px)`
      const g = root.current!.querySelector('.little-guest') as HTMLElement | null
      if (g) {
        // Beside it, on the side where there is room; alone if it is out itself.
        if (ox + side * 84 > W - 40 || ox + side * 84 < 40) side = ox > W / 2 ? -1 : 1
        const at = pet.out ? W / 2 : ox + side * 84
        g.style.transform = `translate(${at - SIZE / 2}px, ${oy - 117.5 * UNIT}px)`
        g.classList.toggle('dances', pet.mode === 'dance')
      }
      const tip = root.current!.querySelector('.little-tip') as HTMLElement | null
      if (tip) { tip.style.left = `${max(4, min(W - tip.offsetWidth - 4, ox - tip.offsetWidth / 2))}px`; const [h, up] = [tip.offsetHeight, oy - SIZE + 6]; tip.style.top = `${up - h >= 2 ? up - h : oy + 8 + h <= H ? oy + 8 : max(2, H - h - 2)}px` }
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
        else if (pet.mode === 'fly') burst('ember', 3, ox, oy - 8, 60)
        else if (pet.mode === 'cheer' || pet.mode === 'eat') burst('ember', 2, ox, top + 20, 110)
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
      // Standing around it needs fewer pictures; asleep hardly any.
      const gap = pet.mode === 'sleep' || (pet.out && world && pet.x > world.r + 100) ? 120 : ['idle', 'sit', 'look', 'think', 'read', 'listen'].includes(pet.mode) ? 50 : ['walk', 'dance', 'point', 'wave'].includes(pet.mode) ? 33 : 0
      // Between two pictures it really rests: waking up sixty times a second only to do nothing costs too.
      if (gap) rest = setTimeout(() => { frame = requestAnimationFrame(tick) }, gap - 16)
      else frame = requestAnimationFrame(tick)
      // Told nothing for a while: the window is hidden, behind a game or a film.
      if (!world || now - drawn < gap - 8 || (inApp && now - told > 5000)) return
      drawn = now
      const dt = min((now - last) / 1000, 0.05)
      last = now
      try {
        if (first) { first = false; pet.reset(world); pet.y = world.t + 130; pet.set('fall') }
        mood.night = [23, 0, 1, 2, 3, 4, 5].includes(new Date().getHours())
        if (mood.note && now > noteOver) { mood.note = false; setSaid(null) }
        const party = now < shown.current.party && shown.current.guest
        mood.music = music || party
        mood.hold = !party && (!!shown.current.panel || shown.current.hungry)
        pet.step(dt, world, mood)
        const { left, top } = local()
        const k = dpr()
        const at = `${Math.round(left * k)} ${Math.round(top * k)}`
        if (at !== place) { place = at; const [x, y] = at.split(' ').map(Number); void host.floatMove(x, y).catch(() => {}) }
        const [px, py] = place.split(' ').map((v) => Number(v) / k)
        const [ox, oy] = inApp ? [pet.x - px, pet.y - py] : [W / 2, H]
        if (pet.mode !== was) {
          if ((pet.mode === 'land' || pet.mode === 'dizzy') && pet.hit > 0.1) burst('dust', 8, ox, oy - 4, 70)
          if (pet.mode === 'cheer' || pet.mode === 'eat') burst('ember', 18, ox, oy - 60, 150)
          if (pet.mode === 'dizzy') burst('ember', 14, ox, oy - 30, 170)
          setAsleep(pet.mode === 'sleep')
          was = pet.mode
        }
        if (pet.mode === 'sneeze' && pet.t > 0.9 && pet.t - dt <= 0.9) burst('ember', 22, ox + pet.face * 22, oy - 34, 190)
        paint(dt, now, ox, oy)
        sparkle(dt, now, ox, oy)
        // Which part of the little window is really there.
        const parts = held ? [[-9999, -9999, 9999, 9999]] : [[ox - HALF - 4, oy - 70, ox + HALF + 4, oy + 2], ...(shown.current.guest ? [[(pet.out ? W / 2 : ox + side * 84) - HALF - 4, oy - 70, (pet.out ? W / 2 : ox + side * 84) + HALF + 4, oy + 2]] : []), ...[...root.current!.querySelectorAll<HTMLElement>('.little-tip')].map((e) => [e.offsetLeft, e.offsetTop, e.offsetLeft + e.offsetWidth, e.offsetTop + e.offsetHeight])]
        const s = JSON.stringify(parts.map((p) => p.map((v) => Math.round(v * k))))
        if (s !== solid) { solid = s; void host.floatSolid(JSON.parse(s)).catch(() => {}) }
      } catch (e) {
        console.error('little', e)
        bits.length = 0
        Object.assign(cur, REST)
        pet.reset(world)
      }
    }
    let rest: ReturnType<typeof setTimeout> | undefined
    let frame = requestAnimationFrame(tick)
    const beat = setInterval(() => { if (performance.now() - drawn < 4000 || !world) void host.floatAlive().catch(() => {}) }, 2000)
    if (import.meta.env.DEV) Object.assign(window, { pet, mood })
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(rest)
      clearInterval(beat)
      clearTimeout(clickTimer)
      for (const o of offs) void o.then((f) => f())
      for (const [n, f] of handlers) body.removeEventListener(n, f as EventListener)
      removeEventListener('contextmenu', noMenu)
    }
  }, [pet])

  // Left open and forgotten, it folds up.
  const [over, setOver] = useState(false)
  useEffect(() => {
    if (!panel || over) return
    const t = setTimeout(() => setPanel(null), 12_000)
    return () => clearTimeout(t)
  }, [panel, over])
  const pick = (f: () => void) => () => { setPanel(null); f() }
  const look = (text: string, shown: string) => pick(() => please({ do: 'ask', text, shown, look: true }))
  const words = async () => {
    const got = await host.selected().catch(() => null)
    setPanel(got ? { kind: 'text', text: got[0], from: got[1] } : { kind: 'text', text: '', from: null })
  }
  const take = async (e: DragEvent) => {
    e.preventDefault()
    shown.current.hungry = false
    const file = e.dataTransfer.files[0]
    if (!file) return
    pet.react('eat')
    try {
      setPanel({ kind: 'given', given: await readGiven(file) })
    } catch (x) {
      setPanel({ kind: 'wrong', text: (x as Error).message })
    }
  }
  const hunger = (on: boolean) => (e: DragEvent) => { e.preventDefault(); shown.current.hungry = on }
  return (
    <div className="little" ref={root} style={{ width: W, height: H }} onDragEnter={hunger(true)} onDragOver={hunger(true)} onDragLeave={hunger(false)} onDrop={(e) => void take(e)}>
      <canvas ref={canvas} style={{ width: W, height: H }} />
      {panel ? (
        <div className="little-tip little-panel" key={panel.kind} onPointerEnter={() => setOver(true)} onPointerLeave={() => setOver(false)}>
          {panel.kind === 'menu' && (
            <div className="grid-4">
              <button onClick={look('Ekranıma bak: oradaki soruyu bul ve adım adım çöz.', 'Ekrandaki soruyu çöz')}><ScanText size={22} /><span>Soruyu çöz</span></button>
              <button onClick={look('Ekranıma bak ve şimdi ne yapmam gerektiğini ekranda işaretleyerek göster (draw_on_screen).', 'Ekranda ne yapacağım?')}><MousePointerClick size={22} /><span>Yol göster</span></button>
              <button onClick={() => void words()}><Languages size={22} /><span>Seçtiğim yazı</span></button>
              <button onClick={pick(() => void host.islandOpen().catch(() => {}))}><PenLine size={22} /><span>Yaz</span></button>
              <button onClick={pick(() => please({ do: 'voice' }))}><Mic size={22} /><span>Konuş</span></button>
              <button onClick={pick(() => please({ do: 'focus', minutes: f.focus ? 0 : 25 }))}><Timer size={22} /><span>{f.focus ? 'Bitir' : 'Odaklan'}</span></button>
              <button disabled={!f.cards} onClick={pick(() => please({ do: 'review' }))}><Layers size={22} /><span>{f.cards ? `${f.cards} kart` : 'Kart yok'}</span></button>
              <button onClick={() => setPanel({ kind: 'more' })}><MoreHorizontal size={22} /><span>Diğer</span></button>
            </div>
          )}
          {panel.kind === 'more' && (
            <div className="little-menu">
              <button onClick={pick(() => void host.showMain())}><AppWindow size={16} /> Iris'i aç</button>
              <button onClick={pick(() => pet.react(asleep ? 'wake' : 'sleep'))}>{asleep ? 'Uyandır' : 'Uyut'}</button>
              <button onClick={pick(() => please({ do: 'hide', what: 'pet' }))}>Gizle</button>
            </div>
          )}
          {panel.kind === 'text' && (panel.from ? (
            <div className="little-text">
              <small>{panel.from === 'selected' ? 'Seçtiğin yazı' : 'Son kopyaladığın yazı'}</small>
              <p>{panel.text.slice(0, 200)}</p>
              <div className="pair">{WITH_TEXT.map(([name, say]) => <button key={name} onClick={pick(() => please({ do: 'ask', text: `${say}\n\n"""\n${panel.text}\n"""`, shown: `${name}: ${panel.text.slice(0, 60)}` }))}>{name}</button>)}</div>
            </div>
          ) : <p className="little-hint">Önce bir yerde yazı seç ya da kopyala, sonra yine bana bas.</p>)}
          {panel.kind === 'given' && (
            <div className="little-text">
              <small>Aldım</small>
              <p>{panel.given.name}</p>
              <div className="pair">{deeds(panel.given).map(([name, say]) => <button key={name} onClick={pick(() => please({ do: 'given', text: say, shown: `${name}: ${panel.given.name}`, given: panel.given }))}>{name}</button>)}</div>
            </div>
          )}
          {panel.kind === 'guest' && f.guest && (
            <div className="little-text">
              <small>{f.guest.name} misafir gönderdi</small>
              {f.guest.note && <p className="letter">{f.guest.note}</p>}
              <div className="pair">{ANSWERS.map((t) => <button key={t} onClick={pick(() => { party(); please({ do: 'reply', id: f.guest!.id, text: t }) })}>{t}</button>)}</div>
              <button onClick={pick(() => void host.showMain())}>Kendim yazayım</button>
            </div>
          )}
          {panel.kind === 'home' && f.home && (
            <div className="little-text">
              <small>Misafirlikten döndüm. {f.home.name} dedi ki:</small>
              <p className="letter">{f.home.reply || 'Bir cevap yok.'}</p>
              <button onClick={pick(() => please({ do: 'home', id: f.home!.id }))}>Tamam</button>
            </div>
          )}
          {panel.kind === 'wrong' && <p className="little-hint">{panel.text}</p>}
        </div>
      ) : said && <button className="little-tip little-said" key={said.title + said.body} onClick={() => { setSaid(null); void host.showMain() }}><b>{said.title}</b>{said.body}</button>}
      <div className="little-body" style={{ width: SIZE, height: SIZE, visibility: 'hidden' }}>
        <Body size={SIZE} wear={wear} />
      </div>
      {guest && <div className={`little-guest${f.guest ? '' : ' leaves'}`} style={{ width: SIZE, height: SIZE }} onClick={() => f.guest && setPanel({ kind: 'guest' })}><Body size={SIZE} wear={guest.wear} /></div>}
    </div>
  )
}
