document.documentElement.classList.add('js')
const still = matchMedia('(prefers-reduced-motion: reduce)').matches

// The diaphragm opens as the page opens, and closes as you scroll away.
const hex = document.getElementById('hex')
const seams = document.getElementById('seams')
let open = still ? 0.8 : 0
function lens() {
  const goal = still ? 0.8 : 0.8 * Math.max(0, 1 - scrollY / innerHeight)
  open += (goal - open) * 0.05
  const r = 2 + open * 36
  const p = Array.from({ length: 6 }, (_, i) => [50 + r * Math.cos((i * Math.PI) / 3 + open * 1.1), 50 + r * Math.sin((i * Math.PI) / 3 + open * 1.1)])
  hex.setAttribute('points', p.map(String).join(' '))
  seams.setAttribute('d', p.map(([x, y], i) => { const [u, v] = p[(i + 1) % 6]; const L = Math.hypot(u - x, v - y); return `M${x} ${y}L${x + ((u - x) / L) * 80} ${y + ((v - y) / L) * 80}` }).join(''))
  if (Math.abs(goal - open) > 0.001) requestAnimationFrame(lens)
  else idle = true
}
let idle = false
lens()
addEventListener('scroll', () => { if (idle && scrollY < innerHeight * 1.2) { idle = false; requestAnimationFrame(lens) } }, { passive: true })

const demo = document.querySelector('.demo')
new IntersectionObserver(([e], o) => { if (e.isIntersecting) { demo.classList.add('on'); o.disconnect() } }, { threshold: 0.5 }).observe(demo)

// Pendulum
const canvas = document.getElementById('pendulum')
const c = canvas.getContext('2d')
const len = document.getElementById('len')
const grav = document.getElementById('grav')
let a = 0.7, w = 0, held = false, last = 0, seen = false
const top0 = [450, 0]
const size = () => 120 + len.value * 150
function frame(now) {
  const dt = Math.min((now - (last || now)) / 1000, 0.04)
  last = now
  if (!held) for (let i = 0; i < 8; i++) { w += (-(grav.value / len.value) * Math.sin(a) - 0.08 * w) * (dt / 8); a += w * (dt / 8) }
  const x = top0[0] + size() * Math.sin(a), y = top0[1] + size() * Math.cos(a)
  c.clearRect(0, 0, 900, 720)
  c.strokeStyle = c.fillStyle = '#1c0700'
  c.lineWidth = 8
  c.beginPath(); c.moveTo(...top0); c.lineTo(x, y); c.stroke()
  c.beginPath(); c.arc(x, y, 78, 0, 7); c.fill()
  if (seen) requestAnimationFrame(frame)
}
new IntersectionObserver(([e]) => { const was = seen; seen = e.isIntersecting; if (seen && !was) { last = 0; requestAnimationFrame(frame) } }).observe(canvas)
const aim = (e) => { const r = canvas.getBoundingClientRect(); a = Math.atan2(((e.clientX - r.left) / r.width) * 900 - top0[0], ((e.clientY - r.top) / r.height) * 720 - top0[1]); w = 0 }
canvas.addEventListener('pointerdown', (e) => { held = true; canvas.setPointerCapture(e.pointerId); aim(e) })
canvas.addEventListener('pointermove', (e) => held && aim(e))
for (const t of ['pointerup', 'pointercancel']) canvas.addEventListener(t, () => (held = false))
