// How the little one on the desktop moves and what it feels like doing. No pictures here, so it can be tested hard.

/** Screen space in page pixels. The ledge is the top of the window in front. */
export type World = { l: number; t: number; r: number; b: number; ledge: { l: number; r: number; t: number } | null }
/** What goes on with Iris and around it. */
export type Mood = { busy: boolean; voice: boolean; music: boolean; note: boolean; night: boolean; /** The person concentrates: it reads beside them. */ focus?: boolean; /** Something of it is open: it stays where it is. */ hold?: boolean }
export type Mode = 'idle' | 'walk' | 'roll' | 'sit' | 'look' | 'stretch' | 'sneeze' | 'sleep' | 'wake' | 'jump' | 'fall' | 'land' | 'dizzy' | 'held' | 'listen' | 'wave' | 'think' | 'dance' | 'cheer' | 'pat' | 'fly' | 'point' | 'read' | 'eat'

/** Half its width. */
export const HALF = 30
/** Its height with the flame and some air above. */
const TALL = 130
const G = 2300
const MAX = 2600
const CALM: Mood = { busy: false, voice: false, music: false, note: false, night: false }
/** How long each thing lasts at most. Nothing lasts for ever, except what the person or Iris is doing. */
const LASTS: Record<Mode, number> = { idle: 5, walk: 14, roll: 6, sit: 16, look: 4, stretch: 1.6, sneeze: 1.5, sleep: 240, wake: 1.4, jump: 4, fall: 6, land: 0.45, dizzy: 2.4, held: 90, listen: 120, wave: 5, think: 300, dance: 24, cheer: 2.4, pat: 2, fly: 8, point: 40, read: 120, eat: 2.2 }
const AIR: Mode[] = ['jump', 'fall']
const finite = (...n: number[]) => n.every(Number.isFinite)

export class Pet {
  x = 0
  /** Where its feet are. */
  y = 0
  vx = 0
  vy = 0
  face: 1 | -1 = 1
  mode: Mode = 'idle'
  /** Seconds in this mode. */
  t = 0
  /** How hard it came down, 0 to 1. */
  hit = 0
  perch: { l: number; t: number } | null = null
  /** Places to show on the screen, one after the other. */
  private path: { x: number; y: number; face: 1 | -1 }[] = []
  private goal = 0
  private wait = 2
  private hadNote = false
  private hadMusic = false
  private wasBusy = false
  private placed = false
  /** Off to a friend: it walks out on the right, and comes in again there. */
  away = false
  /** On its way out, out, or on its way in. */
  out = false
  /** Seconds since anything happened to it. */
  private bored = 0

  constructor(private random: () => number = Math.random) {}

  set(mode: Mode) {
    if (mode !== this.mode) { this.mode = mode; this.t = 0 }
  }

  /** Put back where it can be seen, standing. */
  reset(w: World) {
    Object.assign(this, { x: (w.l + w.r * 3) / 4, y: w.b, vx: 0, vy: 0, perch: null, hit: 0, placed: true, path: [], out: false })
    this.set('idle')
    this.t = 0
  }

  /** Leads the way to things on the screen, given as left, top, right, bottom. None: it comes down again. */
  lead(spots: number[][], w: World) {
    const good = spots.filter((s) => s.length === 4 && finite(...s)).slice(0, 6)
    this.path = good.map(([l, t, r, b]) => (r + 2 * HALF + 20 < w.r ? { x: r + HALF + 16, y: (t + b) / 2 + 48, face: -1 } : { x: l - HALF - 16, y: (t + b) / 2 + 48, face: 1 }))
    this.bored = 0
  }

  grab() { this.bored = 0; this.out = false; this.perch = null; this.vx = this.vy = 0; this.set('held') }
  drag(x: number, y: number) { if (this.mode === 'held' && finite(x, y)) { if (Math.abs(x - this.x) > 1) this.face = x > this.x ? 1 : -1; this.x = x; this.y = y } }
  drop(vx: number, vy: number) {
    if (this.mode !== 'held') return
    const cap = (v: number) => (finite(v) ? Math.max(-MAX, Math.min(MAX, v)) : 0)
    this.vx = cap(vx)
    this.vy = cap(vy)
    this.set('fall')
  }
  /** Something nice was done to it. */
  react(mode: 'pat' | 'cheer' | 'sleep' | 'wake' | 'eat') { if (this.mode !== 'held' && !AIR.includes(this.mode)) { this.bored = 0; this.set(mode) } }

  private rand(a: number, b: number) { return a + (b - a) * this.random() }

  step(dt: number, w: World, mood: Mood = CALM) {
    if (!finite(w.l, w.t, w.r, w.b) || w.r - w.l < 200 || w.b - w.t < 200) return // a screen that is just changing
    if (!finite(dt) || dt <= 0) dt = 1 / 60
    dt = Math.min(dt, 1 / 20)
    const lost = !finite(this.x, this.y, this.vx, this.vy, this.t)
    if (lost || !this.placed) this.reset(w)
    this.t += dt
    this.bored += dt
    if (mood.busy || mood.voice || mood.note) this.bored = 0

    if (this.trip(dt, w)) return
    if (this.mode !== 'held') {
      // Told of something: it counts even in the middle of a jump.
      if (mood.note && !this.hadNote) this.want('wave')
      if (mood.music && !this.hadMusic) this.want('dance')
      if (this.wasBusy && !mood.busy && !mood.voice) this.want('cheer')
      if (!AIR.includes(this.mode)) [this.hadNote, this.hadMusic, this.wasBusy] = [mood.note, mood.music, mood.busy]
      if (this.path.length || this.mode === 'fly' || this.mode === 'point') this.show(dt)
      else if (AIR.includes(this.mode)) this.fly(dt, w)
      else this.ground(dt, w, mood)
    }
    if (this.t > LASTS[this.mode] && (this.mode === 'fly' || this.mode === 'point')) { this.path = []; this.set('fall') }
    if (this.t > LASTS[this.mode]) this.mode === 'held' || AIR.includes(this.mode) ? this.set('fall') : this.set('idle')
    if (AIR.includes(this.mode) && this.t > LASTS[this.mode]) this.reset(w)
    this.keepIn(w)
  }

  private trip(dt: number, w: World): boolean {
    if (this.away && !this.out && this.mode !== 'held' && !AIR.includes(this.mode)) {
      this.path = []
      this.perch = null
      if (w.b - this.y > 4) this.set('fall')
      else this.out = true
    }
    if (!this.out) return false
    this.set('walk')
    this.t %= 10
    this.y = w.b
    this.vx = this.vy = this.bored = 0
    this.face = this.away ? 1 : -1
    const [gone, home] = [w.r + 120, w.r - HALF - 120]
    this.x = this.away ? Math.min(gone, this.x + 120 * dt) : Math.max(home, Math.min(gone, this.x) - 120 * dt)
    if (!this.away && this.x <= home) { this.out = false; this.x = Math.max(home, w.l + HALF); this.set('cheer') }
    return true
  }

  private want(mode: Mode) { if (!AIR.includes(this.mode) && !this.path.length) this.set(mode) }

  private keepIn(w: World) {
    if (!finite(this.x, this.y)) return this.reset(w)
    const [lo, hi] = [w.l + HALF, w.r - HALF]
    if (this.x < lo || this.x > hi) {
      this.x = Math.max(lo, Math.min(hi, this.x))
      if (AIR.includes(this.mode)) this.vx *= -0.55
      else this.face = this.x === lo ? 1 : -1
    }
    if (this.y < w.t + TALL) { this.y = w.t + TALL; this.vy = Math.max(this.vy, 0) }
    if (this.y > w.b) { this.y = w.b; if (!AIR.includes(this.mode)) this.perch = null }
  }

  /** Flies to what it has to show and points at it. */
  private show(dt: number) {
    this.perch = null
    this.vx = this.vy = 0
    const g = this.path[0]
    if (!g) return this.set('fall')
    if (this.mode !== 'fly' && this.mode !== 'point') this.set('fly')
    const k = 1 - Math.exp(-dt * 4)
    const [dx, dy] = [g.x - this.x, g.y - this.y]
    this.x += dx * k
    this.y += dy * k
    if (this.mode === 'fly') {
      this.face = Math.abs(dx) > 4 ? (dx > 0 ? 1 : -1) : g.face
      if (Math.hypot(dx, dy) < 8 || this.t > 3) { this.face = g.face; this.set('point') }
    } else if (this.path.length > 1 && this.t > 6) { this.path.shift(); this.set('fly') }
  }

  private ledge(w: World) {
    const e = w.ledge
    // Not where it would be off the screen or lie on the floor.
    return e && finite(e.l, e.r, e.t) && e.r - e.l > 180 && e.t > w.t + TALL + 20 && e.t < w.b - 60 ? e : null
  }
  private over = (e: { l: number; r: number }) => this.x > e.l + 6 && this.x < e.r - 6

  private fly(dt: number, w: World) {
    const before = this.y
    this.vy = Math.min(this.vy + G * dt, MAX)
    this.x += this.vx * dt
    this.y += this.vy * dt
    if (Math.abs(this.vx) > 20) this.face = this.vx > 0 ? 1 : -1
    if (this.vy > 0 && this.mode === 'jump') this.mode = 'fall'
    const e = this.ledge(w)
    const down = e && this.vy > 0 && before <= e.t + 2 && this.y >= e.t && this.over(e) ? e : null
    if (down || this.y >= w.b) {
      this.y = down ? down.t : w.b
      this.hit = Math.min(Math.abs(this.vy) / 1800, 1)
      // Thrown hard, it bounces.
      if (this.vy > 1100 && !down) { this.vy *= -0.38; this.vx *= 0.7; this.set('jump'); this.mode = 'fall'; return }
      const hard = this.hit > 0.55 || Math.abs(this.vx) > 900
      this.vx = this.vy = 0
      this.perch = down ? { l: down.l, t: down.t } : null
      this.set(hard ? 'dizzy' : 'land')
    }
  }

  /** Is there still something under its feet? The window it stands on may have moved. */
  private stand(w: World): boolean {
    if (!this.perch) {
      if (w.b - this.y > 4) { this.vx = this.vy = 0; this.set('fall'); return false }
      this.y = w.b
      return true
    }
    const e = this.ledge(w)
    const near = e && Math.abs(e.t - this.perch.t) < 90 && Math.abs(e.l - this.perch.l) < 160
    if (e && near) { this.x += e.l - this.perch.l; this.y = e.t; this.perch = { l: e.l, t: e.t } }
    if (!e || !near || !this.over(e)) { this.perch = null; this.vx = this.face * 60; this.vy = 0; this.set('fall'); return false }
    return true
  }

  private ground(dt: number, w: World, mood: Mood) {
    if (!this.stand(w)) return
    if (this.mode === 'land' || this.mode === 'dizzy' || this.mode === 'wake') return
    if (mood.voice) return this.set('listen')
    if (this.mode === 'listen') this.set('idle')
    if (['wave', 'cheer', 'pat', 'eat'].includes(this.mode)) return
    if (mood.busy) return this.set('think')
    if (this.mode === 'think') this.set('idle')
    if (mood.hold) return this.set('idle')
    if (mood.focus) return this.set('read')
    if (this.mode === 'read') this.set('idle')
    if (this.mode === 'dance' && !mood.music) this.set('idle')
    if (this.mode === 'walk' || this.mode === 'roll') return this.go(dt, w)
    if (this.mode === 'sleep') { if (this.bored < 1) this.set('wake'); return }
    if (this.mode !== 'idle') return
    if (this.t < this.wait) return
    this.choose(w, mood)
  }

  private go(dt: number, w: World) {
    const speed = this.mode === 'roll' ? 210 : 62
    const left = this.goal - this.x
    if (Math.abs(left) < speed * dt + 1 || !finite(this.goal)) return this.rest()
    this.face = left > 0 ? 1 : -1
    this.x += this.face * speed * dt
    if (this.x < w.l + HALF || this.x > w.r - HALF) this.rest()
  }

  private rest() { this.wait = this.rand(1.2, 4.5); this.set('idle') }

  private choose(w: World, mood: Mood) {
    this.wait = this.rand(1.5, 5)
    this.t = 0
    if (this.bored > (mood.night ? 45 : 200)) return this.set('sleep')
    const e = this.ledge(w)
    const n = this.random()
    if (n < 0.4) {
      const [a, b] = this.perch && e ? [e.l + HALF, e.r - HALF] : [w.l + HALF + 10, w.r - HALF - 10]
      this.goal = this.rand(a, b)
      const far = this.goal - this.x
      if (Math.abs(far) > 420) this.goal = this.x + Math.sign(far) * this.rand(180, 420)
      return this.set(n < 0.07 ? 'roll' : 'walk')
    }
    if (n < 0.52 && this.perch) return this.leap(this.rand(w.l + 80, w.r - 80), w.b)
    if (n < 0.52 && e) return this.leap(this.rand(e.l + 50, e.r - 50), e.t)
    if (n < 0.64) return this.set('look')
    if (n < 0.76) return this.set('sit')
    if (n < 0.82) return this.set('stretch')
    if (n < 0.86) return this.set('sneeze')
    if (n < 0.9 && mood.music) return this.set('dance')
  }

  /** Jumps so that it comes down at that place. */
  private leap(x: number, y: number) {
    const up = Math.max(this.y - y, 0) + 70
    const v = Math.sqrt(2 * G * up)
    const time = v / G + Math.sqrt((2 * (up + Math.max(y - this.y, 0))) / G)
    if (Math.abs(x - this.x) / time > 1100) x = this.x + Math.sign(x - this.x) * 1100 * time * 0.6
    this.vx = (x - this.x) / time
    this.vy = -v
    this.perch = null
    this.face = this.vx > 0 ? 1 : -1
    this.set('jump')
  }
}
