import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { drive } from './drive'

/** How far back the rings remember the sound. */
const WAVES = 40

// Simplex noise by Ashima Arts and Stefan Gustavson, MIT licence.
const NOISE = /* glsl */ `
vec3 mod289(vec3 x){return x-floor(x*(1./289.))*289.;} vec4 mod289(vec4 x){return x-floor(x*(1./289.))*289.;}
vec4 permute(vec4 x){return mod289(((x*34.)+1.)*x);}
float snoise(vec3 v){
  const vec2 C=vec2(1./6.,1./3.); vec3 i=floor(v+dot(v,C.yyy)); vec3 x0=v-i+dot(i,C.xxx);
  vec3 g=step(x0.yzx,x0.xyz); vec3 l=1.-g; vec3 i1=min(g.xyz,l.zxy); vec3 i2=max(g.xyz,l.zxy);
  vec3 x1=x0-i1+C.xxx; vec3 x2=x0-i2+C.yyy; vec3 x3=x0-.5; i=mod289(i);
  vec4 p=permute(permute(permute(i.z+vec4(0.,i1.z,i2.z,1.))+i.y+vec4(0.,i1.y,i2.y,1.))+i.x+vec4(0.,i1.x,i2.x,1.));
  vec3 ns=vec3(2./7.,.5/7.-1.,1./7.);
  vec4 j=p-49.*floor(p*ns.z*ns.z); vec4 x_=floor(j*ns.z); vec4 y_=floor(j-7.*x_);
  vec4 x=x_*ns.x+ns.yyyy; vec4 y=y_*ns.x+ns.yyyy; vec4 h=1.-abs(x)-abs(y);
  vec4 b0=vec4(x.xy,y.xy); vec4 b1=vec4(x.zw,y.zw); vec4 s0=floor(b0)*2.+1.; vec4 s1=floor(b1)*2.+1.; vec4 sh=-step(h,vec4(0.));
  vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy; vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
  vec3 p0=vec3(a0.xy,h.x); vec3 p1=vec3(a0.zw,h.y); vec3 p2=vec3(a1.xy,h.z); vec3 p3=vec3(a1.zw,h.w);
  vec4 norm=1.79284291400159-.85373472095314*vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3));
  p0*=norm.x;p1*=norm.y;p2*=norm.z;p3*=norm.w;
  vec4 m=max(.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.); m=m*m;
  return 42.*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
}`

// The surface: a drop that the voice pushes. Low tones swell it, high ones make it shiver.
const BODY_V = /* glsl */ `
uniform float uFlow,uLow,uHigh,uLevel; varying vec3 vP,vN,vE; ${NOISE}
vec3 push(vec3 n){
  float slow=snoise(n*.95+vec3(0.,uFlow*.55,uFlow*.2)), quick=snoise(n*1.9-vec3(uFlow*.9,0.,uFlow*.4));
  return n*(1.+slow*(.014+uLow*.085)+quick*(.004+uHigh*.05)+uLevel*.07);
}
void main(){
  vec3 n=normalize(position), up=abs(n.y)>.95?vec3(1.,0.,0.):vec3(0.,1.,0.);
  vec3 t=normalize(cross(up,n)), b=cross(n,t), p=push(n);
  vec3 q=cross(push(normalize(n+t*.012))-p,push(normalize(n+b*.012))-p);
  vec4 e=modelViewMatrix*vec4(p,1.);
  vP=p; vN=normalize(normalMatrix*q); vE=e.xyz; gl_Position=projectionMatrix*e;
}`

// Inside, the light is followed a little way through glowing threads, so it has real depth.
const BODY_F = /* glsl */ `
uniform float uFlow,uLevel,uHeat,uTwist,uBirth; uniform mat3 uBack; varying vec3 vP,vN,vE; ${NOISE}
vec3 fire(float h){
  vec3 c=mix(vec3(.055,.008,.002),vec3(.42,.055,.008),smoothstep(0.,.3,h));
  c=mix(c,vec3(1.,.24,.06),smoothstep(.25,.6,h)); c=mix(c,vec3(1.,.55,.22),smoothstep(.55,.85,h));
  return mix(c,vec3(1.,.92,.78),smoothstep(.85,1.25,h));
}
float threads(vec3 p){
  float a=p.y*uTwist; p.xz=mat2(cos(a),-sin(a),sin(a),cos(a))*p.xz;
  vec3 w=p*.78+vec3(0.,uFlow*.16,0.); w+=.55*vec3(snoise(w+uFlow*.1),snoise(w.yzx-uFlow*.12),0.);
  float r=1.-abs(snoise(w*1.3)); r*=r; r*=r; return r*r*.6+r*.4;
}
void main(){
  vec3 N=normalize(vN), V=normalize(-vE); float face=clamp(dot(N,V),0.,1.), rim=pow(1.-face,2.6);
  vec3 ray=uBack*refract(-V,N,.8), p=vP; float glow=0., dim=1.;
  for(int i=0;i<6;i++){ float r=length(p); if(r>1.25) break;
    glow+=threads(p)*dim*(.3+.3*smoothstep(1.,.3,r)); glow+=exp(-r*r*6.)*dim*(.1+uLevel*.3); dim*=.8; p+=ray*.27; }
  vec3 c=fire(.02+glow*(.5+uHeat*.2)+rim*(.42+uLevel*.2));
  // A soft window of light above, a small sharp one, and a cool reflection below.
  vec3 R=reflect(-V,N), H=normalize(normalize(vec3(-.45,.75,.6))+V);
  c+=vec3(1.,.86,.72)*(smoothstep(.35,1.,R.y)*smoothstep(.75,-.35,R.x)*.2+pow(max(dot(N,H),0.),260.)*.75+pow(max(dot(N,H),0.),22.)*.1);
  c+=vec3(1.,.36,.12)*pow(1.-face,4.5)*(.55+uLevel*.7)+vec3(.35,.4,.6)*smoothstep(-.45,-.95,R.y)*rim*.35;
  c*=.8+.2*smoothstep(-1.1,.6,vP.y); c=mix(vec3(1.,.5,.26),c,smoothstep(.1,.9,uBirth));
  c=c/(1.+max(c-1.,0.)*.6); gl_FragColor=vec4(pow(c,vec3(.8)),1.);
}`

const FLAT_V = /* glsl */ `varying vec2 vU; void main(){ vU=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`
// Light around it, and what was just said running outwards as rings.
const HALO_F = /* glsl */ `
uniform float uLevel,uBirth,uTime,uWave[${WAVES}]; varying vec2 vU;
void main(){
  float r=length(vU), d=max(r-.92,0.), a=exp(-d*2.5)*(.2+uLevel*.34)+exp(-d*.95)*.07, at=clamp(d/2.1,0.,1.)*${(WAVES - 1).toFixed(1)};
  int i=int(at); float w=mix(uWave[i],uWave[min(i+1,${WAVES - 1})],fract(at));
  a+=w*w*.5*exp(-d*1.35)*smoothstep(0.,.12,d); a*=smoothstep(3.,1.7,r)*uBirth;
  a+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9,78.2))+uTime)*43758.5)-.5)/160.;
  gl_FragColor=vec4(mix(vec3(1.,.22,.05),vec3(1.,.5,.22),exp(-d*3.)),max(a,0.));
}`

const DUST_V = /* glsl */ `
attribute vec3 aSeed; uniform float uTime,uSpin,uPull,uLevel,uBirth,uDpr; varying float vA;
void main(){
  float r=mix(1.35+aSeed.x*aSeed.x*1.5,1.14+aSeed.x*.28,uPull)+uLevel*.22*aSeed.z;
  float a=aSeed.y*6.283+uSpin*(.35+aSeed.z*.65)/r, tilt=(aSeed.z-.5)*2.6*(1.-uPull*.7);
  vec3 p=vec3(cos(a)*r,sin(a*1.+aSeed.x*40.)*.07+sin(tilt)*r*.8*cos(a+aSeed.x*9.),sin(a)*r)*mix(.3,1.,uBirth);
  vec4 e=modelViewMatrix*vec4(p,1.); vA=(.35+.65*aSeed.z)*(.55+.45*sin(uTime*1.3+aSeed.x*60.))*uBirth;
  gl_PointSize=(3.+aSeed.z*aSeed.z*6.5+uLevel*3.)*uDpr*(4.6/-e.z)*.5; gl_Position=projectionMatrix*e;
}`
const DUST_F = /* glsl */ `varying float vA; void main(){ float d=length(gl_PointCoord-.5); gl_FragColor=vec4(1.,.55,.28,vA*smoothstep(.5,0.,d)); }`

export default function Orb({ mini }: { mini?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = box.current!
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
    let gl: THREE.WebGLRenderer
    try { gl = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: mini ? 'low-power' : 'high-performance' }) } catch { return } // no graphics card: the words remain
    const dpr = Math.min(devicePixelRatio, mini ? 1.25 : 1.75)
    gl.setPixelRatio(dpr)
    gl.outputColorSpace = THREE.LinearSRGBColorSpace // the shaders already write screen colours
    el.append(gl.domElement)
    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 30)
    const u = { uTime: { value: 0 }, uFlow: { value: 0 }, uSpin: { value: 0 }, uLow: { value: 0 }, uHigh: { value: 0 }, uLevel: { value: 0 }, uHeat: { value: 0 }, uTwist: { value: 0 }, uPull: { value: 0 }, uBirth: { value: 0 }, uDpr: { value: dpr }, uBack: { value: new THREE.Matrix3() }, uWave: { value: new Array<number>(WAVES).fill(0) } }
    const light = { uniforms: u, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }
    const ball = new THREE.Mesh(mini ? new THREE.SphereGeometry(1, 80, 56) : new THREE.SphereGeometry(1, 160, 110), new THREE.ShaderMaterial({ uniforms: u, vertexShader: BODY_V, fragmentShader: BODY_F }))
    const halo = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), new THREE.ShaderMaterial({ ...light, vertexShader: FLAT_V, fragmentShader: HALO_F, depthTest: false }))
    halo.renderOrder = -1
    const N = 620
    const seeds = new THREE.BufferGeometry()
    seeds.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3))
    seeds.setAttribute('aSeed', new THREE.BufferAttribute(Float32Array.from({ length: N * 3 }, Math.random), 3))
    const dust = new THREE.Points(seeds, new THREE.ShaderMaterial({ ...light, vertexShader: DUST_V, fragmentShader: DUST_F }))
    dust.frustumCulled = false
    dust.rotation.x = 0.35
    scene.add(halo, ball, dust)

    const size = () => {
      const [w, h] = [el.clientWidth || 1, el.clientHeight || 1]
      gl.setSize(w, h)
      camera.aspect = w / h
      camera.position.z = 7.4 / Math.min(1, camera.aspect)
      camera.updateProjectionMatrix()
    }
    const ro = new ResizeObserver(size)
    ro.observe(el)
    size()
    let [lookX, lookY] = [0, 0]
    const look = (e: PointerEvent) => { lookX = e.clientX / innerWidth - 0.5; lookY = e.clientY / innerHeight - 0.5 }
    addEventListener('pointermove', look)

    let last = 0
    let wave = 0
    const inv = new THREE.Matrix4()
    let rest: ReturnType<typeof setTimeout> | undefined
    let frame = requestAnimationFrame(function draw(ms) {
      // The small one is always there: calm while nothing happens, and still while they look elsewhere.
      const calmNow = mini && (drive.mode === 'listen' || drive.mode === 'start') && u.uBirth.value === 1
      if (mini) rest = setTimeout(() => { frame = requestAnimationFrame(draw) }, calmNow ? 40 : 20)
      else frame = requestAnimationFrame(draw)
      if (calmNow && !document.hasFocus()) return
      const dt = Math.min((ms - (last || ms)) / 1000, 0.05)
      last = ms
      const { mode, level, low, high } = drive
      const toward = (k: 'uLow' | 'uHigh' | 'uLevel' | 'uHeat' | 'uTwist' | 'uPull', goal: number, up = 5, down = up) => (u[k].value += (goal - u[k].value) * (1 - Math.exp(-dt * (goal > u[k].value ? up : down))))
      const quiet = calm ? 0.35 : 1
      // Fast up, slow down: it jumps with a syllable and sinks back like something heavy.
      toward('uLevel', mode === 'think' ? 0.12 + 0.1 * Math.sin(ms / 260) : level, 22, 6)
      toward('uLow', low * quiet, 18, 5)
      toward('uHigh', high * quiet, 24, 7)
      toward('uHeat', mode === 'talk' ? 1 : mode === 'hear' ? 0.6 : mode === 'think' ? 0.75 : 0.15, 3)
      toward('uTwist', mode === 'think' ? 2.4 : 0.25, 2.2)
      toward('uPull', mode === 'think' ? 1 : mode === 'hear' ? 0.45 : 0, 2.2)
      u.uTime.value += dt
      u.uFlow.value += dt * quiet * (0.5 + u.uTwist.value * 0.75 + u.uLevel.value * 1.6)
      u.uSpin.value += dt * quiet * (0.22 + u.uPull.value * 2.4 + u.uLevel.value * 0.9)
      u.uBirth.value = calm ? 1 : Math.min(u.uBirth.value + dt / 1.5, 1)
      if ((wave += dt) > 0.028) {
        wave = 0
        u.uWave.value.pop()
        u.uWave.value.unshift(mode === 'talk' || mode === 'hear' ? u.uLevel.value : 0)
      }
      const b = u.uBirth.value - 1
      const born = 1 + 2.4 * b * b * b + 1.4 * b * b // comes in a little too far, then settles
      ball.scale.setScalar(Math.max(born, 0.001) * (1 + (mode === 'think' ? -0.06 : 0) + Math.sin(u.uTime.value * 1.1) * 0.012 * quiet))
      ball.rotation.y += (lookX * 0.7 - ball.rotation.y) * 0.05
      ball.rotation.x += (lookY * 0.5 - ball.rotation.x) * 0.05
      ball.position.y = Math.sin(u.uTime.value * 0.8) * 0.035 * quiet
      halo.position.y = ball.position.y
      ball.updateMatrixWorld()
      u.uBack.value.setFromMatrix4(inv.multiplyMatrices(camera.matrixWorldInverse, ball.matrixWorld).invert())
      gl.render(scene, camera)
    })
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(rest)
      ro.disconnect()
      removeEventListener('pointermove', look)
      for (const m of [ball, halo, dust]) { m.geometry.dispose(); m.material.dispose() }
      gl.dispose()
      gl.forceContextLoss()
      gl.domElement.remove()
    }
  }, [mini])
  return <div className="orb" ref={box} aria-hidden />
}
