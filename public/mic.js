// Runs next to the sound card: passes on the microphone in pieces of 512 samples (32 ms).
class Mic extends AudioWorkletProcessor {
  constructor() {
    super()
    this.buf = new Float32Array(512)
    this.n = 0
  }
  process([[ch]]) {
    if (ch)
      for (const v of ch) {
        this.buf[this.n++] = v
        if (this.n === 512) {
          this.port.postMessage(this.buf.slice())
          this.n = 0
        }
      }
    return true
  }
}
registerProcessor('mic', Mic)
