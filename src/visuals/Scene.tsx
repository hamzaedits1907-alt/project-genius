import { Download } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'

export type ScenePart = {
  shape: string
  size: number[]
  position: number[]
  rotation?: number[]
  color?: string
  label?: string
  explode?: number[]
  spin?: number[]
  orbit?: number[]
  /** lathe: outline [radius, height]. extrude: outline [x, y]. pipe: the way [x, y, z]. */
  points?: number[][]
  material?: string
  /** Copies: ring [how many, radius] around y, or row [how many, dx, dy, dz]. */
  ring?: number[]
  row?: number[]
}

const v3 = (a: unknown, d = 0): [number, number, number] => [0, 1, 2].map((i) => (Array.isArray(a) && Number.isFinite(Number(a[i])) ? Number(a[i]) : d)) as [number, number, number]
const pos = (v: unknown, d: number) => (Number(v) > 0 ? Number(v) : d)

const outline = (v: unknown) => (Array.isArray(v) ? v.filter((q) => Array.isArray(q) && q.length > 1 && q.every((n) => Number.isFinite(Number(n)))).map((q) => q.map(Number)).slice(0, 200) : []) as number[][]

/** A flat outline made `depth` thick, its middle at zero, with an optional round hole. */
function flat(pts: number[][], depth: number, hole = 0) {
  const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)))
  if (hole) shape.holes.push(new THREE.Path().absarc(0, 0, hole, 0, Math.PI * 2, true))
  return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 24 }).translate(0, 0, -depth / 2)
}

const MATERIALS: Record<string, THREE.MeshPhysicalMaterialParameters> = {
  metal: { metalness: 0.92, roughness: 0.28 },
  glass: { metalness: 0, roughness: 0.06, transparent: true, opacity: 0.32, clearcoat: 1 },
  rubber: { metalness: 0, roughness: 0.95 },
  shiny: { metalness: 0.05, roughness: 0.15, clearcoat: 1 },
  glow: { metalness: 0, roughness: 0.6, emissiveIntensity: 0.9 },
  plain: { metalness: 0.05, roughness: 0.55 },
}

/** Rings and rows become single parts; only the first copy keeps the name. */
export function copies(parts: ScenePart[]): ScenePart[] {
  return parts.flatMap((p) => {
    const at = v3(p.position)
    const n = Math.min(Math.max(Math.round(Number((p.ring ?? p.row)?.[0]) || 1), 1), 48)
    if (n === 1) return [p]
    return Array.from({ length: n }, (_, i) => {
      const t = (i / n) * Math.PI * 2, R = Number(p.ring?.[1]) || 1
      const d = p.ring ? [R * Math.cos(t), 0, R * Math.sin(t)] : v3(p.row!.slice(1)).map((v) => v * i)
      const rotation = p.ring ? [v3(p.rotation)[0], v3(p.rotation)[1] - (t * 180) / Math.PI, v3(p.rotation)[2]] : p.rotation
      return { ...p, position: at.map((v, k) => v + d[k]), rotation, label: i ? undefined : p.label }
    })
  })
}

function geometry(p: ScenePart): THREE.BufferGeometry {
  const [a, b, c] = Array.isArray(p.size) ? p.size : []
  switch (p.shape) {
    case 'sphere': return new THREE.SphereGeometry(pos(a, 1), 40, 24)
    case 'cylinder': return new THREE.CylinderGeometry(pos(a, 1), pos(a, 1), pos(b, 1), 40)
    case 'cone': return new THREE.ConeGeometry(pos(a, 1), pos(b, 1), 40)
    case 'torus': return new THREE.TorusGeometry(pos(a, 1), pos(b, 0.2), 20, 56)
    case 'tube': {
      const [R, r, h] = [pos(a, 1), Math.min(pos(b, 0.8), pos(a, 1) * 0.98), pos(c, 1)]
      return new THREE.LatheGeometry([[r, -h / 2], [R, -h / 2], [R, h / 2], [r, h / 2], [r, -h / 2]].map(([x, y]) => new THREE.Vector2(x, y)), 48)
    }
    case 'capsule': return new THREE.CapsuleGeometry(pos(a, 0.5), pos(b, 1), 12, 32)
    case 'dome': return new THREE.SphereGeometry(pos(a, 1), 40, 20, 0, Math.PI * 2, 0, Math.PI / 2)
    case 'ellipsoid': return new THREE.SphereGeometry(1, 40, 24).scale(pos(a, 1), pos(b, 1), pos(c, 1))
    case 'wedge': return flat([[-pos(a, 1) / 2, -pos(b, 1) / 2], [pos(a, 1) / 2, -pos(b, 1) / 2], [-pos(a, 1) / 2, pos(b, 1) / 2]], pos(c, 1))
    case 'gear': {
      const [R, h, n] = [pos(a, 1), pos(b, 0.3), Math.round(Math.min(Math.max(pos(c, 16), 6), 60))]
      const out = Array.from({ length: n }, (_, i) => [0.82, 1, 1, 0.82].map((k, j) => { const t = ((i + [0, 0.18, 0.42, 0.6][j]) / n) * Math.PI * 2; return [R * k * Math.cos(t), R * k * Math.sin(t)] })).flat()
      return flat(out, h, R * 0.28).rotateX(Math.PI / 2)
    }
    case 'coil': {
      const [R, h, n] = [pos(a, 0.5), pos(b, 2), Math.min(pos(c, 6), 30)]
      return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: Math.ceil(n * 14) + 1 }, (_, i) => { const q = i / Math.ceil(n * 14), t = q * n * Math.PI * 2; return new THREE.Vector3(R * Math.cos(t), (q - 0.5) * h, R * Math.sin(t)) })), Math.ceil(n * 40), Math.min((h / n) * 0.22, R * 0.3), 10)
    }
    case 'lathe': {
      const pts = outline(p.points)
      if (pts.length > 1) return new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(Math.max(x, 0), y)), 56)
      break
    }
    case 'extrude': {
      const pts = outline(p.points)
      if (pts.length > 2) return flat(pts, pos(a, 0.5))
      break
    }
    case 'pipe': {
      const pts = outline(p.points)
      if (pts.length > 1) return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((q) => new THREE.Vector3(q[0], q[1], q[2] ?? 0))), pts.length * 16, pos(a, 0.1), 16)
      break
    }
  }
  return new THREE.BoxGeometry(pos(a, 1), pos(b, 1), pos(c, 1))
}
export default function Scene({ title, parts, style }: { title?: string; parts: ScenePart[]; style?: string }) {
  const box = useRef<HTMLDivElement>(null)
  const labels = useRef<HTMLDivElement>(null)
  const sheet = useRef<HTMLDivElement>(null)
  const ctl = useRef({ explode: 0, cut: 0, blueprint: style === 'blueprint', save: () => {} })
  const [explode, setExplode] = useState(0)
  const [cut, setCut] = useState(0)
  const [blueprint, setBlueprint] = useState(style === 'blueprint')
  Object.assign(ctl.current, { explode, cut, blueprint })

  useEffect(() => {
    const el = box.current!
    const list = copies(parts.slice(0, 80)).slice(0, 260)
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    renderer.localClippingEnabled = true
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    el.prepend(renderer.domElement)
    const scene = new THREE.Scene()
    const pmrem = new THREE.PMREMGenerator(renderer)
    const room = pmrem.fromScene(new RoomEnvironment(), 0.04)
    scene.environment = room.texture
    scene.environmentIntensity = 0.75
    const key = new THREE.DirectionalLight('#fff3ea', 2.4)
    key.position.set(4, 7, 5)
    const rim = new THREE.DirectionalLight('#ff5b2e', 1.6)
    rim.position.set(-6, 2, -5)
    scene.add(key, rim)
    const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 1000)
    const orbit = new OrbitControls(camera, renderer.domElement)
    orbit.enableDamping = true
    const plane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0)
    const group = new THREE.Group()
    scene.add(group)

    const tags = labels.current!
    const leads = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    tags.append(leads)
    const made = list.map((p) => {
      const g = geometry(p)
      const color = new THREE.Color()
      try { color.setStyle(p.color ?? '#bbbbbb') } catch { color.set('#bbbbbb') }
      const solid = new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({ color, side: THREE.DoubleSide, ...(MATERIALS[p.material ?? ''] ?? MATERIALS.plain), ...(p.material === 'glow' ? { emissive: color } : {}) }))
      solid.castShadow = p.material !== 'glass'
      solid.receiveShadow = true
      const lines = new THREE.LineSegments(new THREE.EdgesGeometry(g, 25), new THREE.LineBasicMaterial({ color: '#f3f1ec' }))
      const node = new THREE.Group()
      // On paper: dark bodies hide what is behind them, and a slightly larger back side makes the outline.
      const paper = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: '#101010', polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }))
      const rimLine = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: '#f3f1ec', side: THREE.BackSide }))
      rimLine.scale.setScalar(1.018)
      node.add(solid, lines, paper, rimLine)
      const base = new THREE.Vector3(...v3(p.position))
      node.position.copy(base)
      node.rotation.set(...(v3(p.rotation).map(THREE.MathUtils.degToRad) as [number, number, number]))
      group.add(node)
      let tag: HTMLSpanElement | undefined
      let line: SVGLineElement | undefined
      if (p.label) {
        tag = document.createElement('span')
        tag.textContent = p.label
        labels.current!.append(tag)
        line = document.createElementNS('http://www.w3.org/2000/svg', 'line')
        leads.append(line)
      }
      return { p, node, solid, lines, base, tag, line, paper, rimLine }
    })
    const bounds = new THREE.Box3().setFromObject(group)
    const center = bounds.getCenter(new THREE.Vector3())
    const radius = Math.max(bounds.getSize(new THREE.Vector3()).length() / 2, 0.5)
    camera.position.copy(center).add(new THREE.Vector3(0.75, 0.5, 1).normalize().multiplyScalar(radius * 3))
    const home = camera.position.clone().sub(center)
    let flown = 0
    let began = 0
    const halt = () => (flown = 1)
    renderer.domElement.addEventListener('pointerdown', halt)
    renderer.domElement.addEventListener('wheel', halt, { passive: true })
    orbit.target.copy(center)
    key.position.copy(center).add(new THREE.Vector3(0.55, 1, 0.65).multiplyScalar(radius * 2.2))
    key.target.position.copy(center)
    scene.add(key.target)
    key.castShadow = true
    key.shadow.mapSize.set(2048, 2048)
    key.shadow.bias = -0.0005
    key.shadow.normalBias = radius * 0.004
    Object.assign(key.shadow.camera, { left: -radius * 2, right: radius * 2, top: radius * 2, bottom: -radius * 2, near: 0.01, far: radius * 8 })
    const floor = new THREE.Mesh(new THREE.CircleGeometry(radius * 4, 48).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.45 }))
    floor.position.set(center.x, bounds.min.y - radius * 0.02, center.z)
    floor.receiveShadow = true
    scene.add(floor)
    // Technical drawing: front, top and side without perspective, each with its size.
    const dims = bounds.getSize(new THREE.Vector3())
    const flatCam = new THREE.OrthographicCamera()
    const VIEWS: { name: string; from: [number, number, number]; up: [number, number, number]; w: number; h: number; col: number; row: number }[] = [
      { name: 'Önden', from: [0, 0, 1], up: [0, 1, 0], w: dims.x, h: dims.y, col: 0, row: 0 },
      { name: 'Yandan', from: [1, 0, 0], up: [0, 1, 0], w: dims.z, h: dims.y, col: 1, row: 0 },
      { name: 'Üstten', from: [0, 1, 0], up: [0, 0, -1], w: dims.x, h: dims.z, col: 0, row: 1 },
    ]
    const unitNr = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',')
    // Parts without their own direction move away from the middle.
    const away = made.map((m) => (m.p.explode ? new THREE.Vector3(...v3(m.p.explode)) : m.base.clone().sub(center).multiplyScalar(0.9)))

    const size = () => {
      const [w, h] = [el.clientWidth, el.clientHeight]
      renderer.setSize(w, h)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
    }
    const ro = new ResizeObserver(size)
    ro.observe(el)
    ctl.current.save = () => {
      const a = document.createElement('a')
      a.download = `${title || 'iris'}.png`
      a.href = renderer.domElement.toDataURL('image/png')
      a.click()
    }

    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    let seen = true
    const io = new IntersectionObserver(([e]) => (seen = e.isIntersecting))
    io.observe(el)
    const tell = sheet.current!
    tell.innerHTML = ''
    for (const v of VIEWS) {
      const d = document.createElement('span')
      d.textContent = `${v.name}: ${unitNr(v.w)} × ${unitNr(v.h)}`
      d.style.left = `${v.col * 50}%`
      d.style.top = `${v.row * 50}%`
      tell.append(d)
    }
    const p2 = new THREE.Vector3()
    const draw = (ms: number) => {
      if (!seen) return
      const t = still ? 0 : ms / 1000
      const { explode, cut, blueprint } = ctl.current
      plane.constant = center.z + radius * (1 - cut * 2)
      const spots: { tag: HTMLSpanElement; line: SVGLineElement; x: number; y: number }[] = []
      made.forEach(({ p, node, solid, lines, base, tag, line, paper, rimLine }, i) => {
        node.position.copy(base).addScaledVector(away[i], explode)
        const [r, speed] = Array.isArray(p.orbit) ? p.orbit.map(Number) : []
        if (r) node.position.add(new THREE.Vector3(Math.cos(t * speed * 6.283) * r, 0, Math.sin(t * speed * 6.283) * r))
        if (p.spin) {
          const s = v3(p.spin)
          const rot = v3(p.rotation)
          node.rotation.set(...(rot.map((d, k) => THREE.MathUtils.degToRad(d) + t * s[k] * 6.283) as [number, number, number]))
        }
        solid.visible = !blueprint
        lines.visible = paper.visible = rimLine.visible = blueprint
        const clip = cut > 0 ? [plane] : []
        ;(solid.material as THREE.Material).clippingPlanes = clip
        for (const o of [lines, paper, rimLine]) (o.material as THREE.Material).clippingPlanes = clip
        if (tag) {
          node.getWorldPosition(p2).project(camera)
          tag.hidden = p2.z > 1
          spots.push({ tag, line: line!, x: ((p2.x + 1) / 2) * el.clientWidth, y: ((1 - p2.y) / 2) * el.clientHeight })
        }
      })
      const [w, h] = [el.clientWidth, el.clientHeight]
      // Names stand at the left or right edge, in the order of their parts, so no two ever cross.
      for (const left of [true, false]) {
        const mine = spots.filter((s) => (s.x < w / 2) === left).sort((a, b) => a.y - b.y)
        let low = 14
        mine.forEach((s, i) => {
          const y = Math.max(Math.min(Math.max(s.y, low), h - 30 * (mine.length - i)), 4)
          low = y + 30
          const tw = s.tag.offsetWidth, x = left ? 12 : w - tw - 12
          s.tag.style.transform = `translate(${x}px, ${y}px)`
          s.line.setAttribute('x1', `${left ? x + tw + 4 : x - 4}`)
          s.line.setAttribute('y1', `${y + 12}`)
          s.line.setAttribute('x2', `${s.x}`)
          s.line.setAttribute('y2', `${s.y}`)
        })
      }
      tags.hidden = blueprint
      tell.hidden = !blueprint
      floor.visible = !blueprint && cut === 0
      // The camera flies in, until they take it themselves.
      if (flown < 1 && !still) {
        began ||= ms
        flown = Math.min((ms - began) / 1900, 1)
        const far = (1 - flown) ** 3
        camera.position.copy(home).applyAxisAngle(camera.up, far * 1.5).multiplyScalar(1 + far * 0.7).add(center)
      }
      orbit.update()
      renderer.setScissorTest(false)
      renderer.setViewport(0, 0, w, h)
      renderer.clear()
      if (!blueprint) return renderer.render(scene, camera)
      const [cw, ch] = [w / 2, h / 2]
      renderer.setScissorTest(true)
      // One scale for all views, as on paper.
      const k = Math.max(...VIEWS.map((v) => Math.max(v.w / (cw - 90), v.h / (ch - 90)))) * (1 + explode * 0.9) || 0.01
      for (const v of VIEWS) {
        const rect = [v.col * cw, (1 - v.row) * ch, cw, ch] as const
        renderer.setViewport(...rect)
        renderer.setScissor(...rect)
        Object.assign(flatCam, { left: (-cw / 2) * k, right: (cw / 2) * k, top: (ch / 2) * k, bottom: (-ch / 2) * k, near: 0.01, far: radius * 20 })
        flatCam.up.set(...v.up)
        flatCam.position.copy(center).addScaledVector(p2.set(...v.from), radius * 8)
        flatCam.lookAt(center)
        flatCam.updateProjectionMatrix()
        renderer.render(scene, flatCam)
      }
      renderer.setViewport(cw, 0, cw, ch)
      renderer.setScissor(cw, 0, cw, ch)
      renderer.render(scene, camera)
    }
    size()
    renderer.setAnimationLoop(draw)
    return () => {
      renderer.setAnimationLoop(null)
      ro.disconnect()
      io.disconnect()
      orbit.dispose()
      for (const m of made) {
        for (const o of [m.solid, m.lines, m.paper, m.rimLine]) {
          o.geometry.dispose()
          ;(o.material as THREE.Material).dispose()
        }
      }
      room.dispose()
      pmrem.dispose()
      floor.geometry.dispose()
      renderer.dispose()
      renderer.forceContextLoss() // browsers allow only a few 3D views at once
      renderer.domElement.remove()
      tags.replaceChildren()
    }
  }, [parts, title])

  return (
    <figure className="visual">
      <figcaption>
        <span>{title}</span>
        <button aria-pressed={blueprint} onClick={() => setBlueprint(!blueprint)}>Teknik çizim</button>
        <button onClick={() => ctl.current.save()} aria-label="Resim olarak kaydet" title="Resim olarak kaydet"><Download size={16} strokeWidth={1.75} /></button>
      </figcaption>
      <div className={`scene${blueprint ? ' blueprint' : ''}`} ref={box}><div className="scene-labels" ref={labels} /><div className="scene-sheet" ref={sheet} hidden /></div>
      <div className="sliders">
        <label>Parçalara ayır<input type="range" min={0} max={1.5} step={0.01} value={explode} onChange={(e) => setExplode(+e.target.value)} /></label>
        <label>Kesit al<input type="range" min={0} max={0.95} step={0.01} value={cut} onChange={(e) => setCut(+e.target.value)} /></label>
      </div>
    </figure>
  )
}
