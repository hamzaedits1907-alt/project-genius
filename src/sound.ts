// The parts of talking that need no microphone: noticing speech, packing sound, cutting text to say.
export const RATE = 16_000
const FRAME_MS = (512 / RATE) * 1000

export const loudness = (f: Float32Array) => Math.sqrt(f.reduce((s, v) => s + v * v, 0) / f.length)

/** Notices when someone starts and stops talking. Learns how loud the room is. */
export class Ear {
  private floor = 0.006
  private before: Float32Array[] = []
  private taken: Float32Array[] = []
  private loud = 0
  private still = 0
  speaking = false

  /** One piece of sound. While Iris itself talks (`over`) it takes a clearer voice to interrupt. */
  feed(f: Float32Array, over = false): 'start' | Float32Array[] | null {
    const level = loudness(f)
    const line = Math.max(this.floor * 3, 0.012) * (over ? 2.5 : 1)
    if (!this.speaking) {
      if (level < line) this.floor += (level - this.floor) * 0.05
      this.before.push(f)
      if (this.before.length > 14) this.before.shift() // the first sound of a word is quiet
      this.loud = level > line ? this.loud + 1 : Math.max(this.loud - 1, 0)
      if (this.loud < (over ? 10 : 4)) return null
      this.speaking = true
      this.taken = this.before
      this.before = []
      this.still = 0
      return 'start'
    }
    this.taken.push(f)
    this.still = level > line * 0.7 ? 0 : this.still + 1
    const long = this.taken.length * FRAME_MS
    if (this.still * FRAME_MS < 900 && long < 45_000) return null
    const said = this.taken
    const voiced = said.length - 14 - this.still
    this.reset()
    return voiced * FRAME_MS > 160 ? said : [] // a cough or a click is nothing
  }

  reset() {
    this.speaking = false
    this.taken = []
    this.before = []
    this.loud = this.still = 0
  }
}

/** Sound as a wav file in base64. */
export function toWav(frames: Float32Array[]): string {
  const n = frames.reduce((s, f) => s + f.length, 0)
  const v = new DataView(new ArrayBuffer(44 + n * 2))
  const text = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)))
  text(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); text(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
  v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); text(36, 'data'); v.setUint32(40, n * 2, true)
  let at = 44
  for (const f of frames) for (const s of f) { v.setInt16(at, Math.max(-1, Math.min(1, s)) * 32767, true); at += 2 }
  const bytes = new Uint8Array(v.buffer)
  let out = ''
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(out)
}

/** What can be read out: no code, links or signs. */
export const speakable = (text: string) =>
  text.replace(/```[\s\S]*?(```|$)/g, ' ').replace(/\$\$?[^$]*\$\$?/g, ' ').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/https?:\/\/\S+/g, '').replace(/^\s*(#+|[-*•]|\d+\.)\s+/gm, '').replace(/[*_`#>|~]/g, '').replace(/\s+/g, ' ').trim()

/** The first whole sentence of a text that is still growing, or ''. Enough of it to be worth a request. */
export function firstSentence(text: string): string {
  const m = text.match(/^[\s\S]{24,}?[.!?…](?=\s)/)
  return m?.[0] ?? ''
}
