// The account: signing in, whether they may come in, and calls to the server.
import { useSyncExternalStore } from 'react'
import type { ProviderId } from './ai'

const URL_ = 'https://mkfcqdpuujnkikiwibgo.supabase.co'
// Public by design: it says which project this is, and opens nothing by itself.
const KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im1rZmNxZHB1dWpua2lraXdpYmdvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI0MTEwMzYsImV4cCI6MjEwNzk4NzAzNn0.HOAp-vZSeLd5x6OoIUEyKCikZazWPn9qC2W15Tttlvo'
export const SITE = 'https://hey-iris.netlify.app'

type Session = { access_token: string; refresh_token: string; expires_at: number; user: { id: string; email: string } }
export type Access = { state: 'in' | 'waiting' | 'blocked' | 'closed'; admin: boolean; message: string; wish: string; shared: boolean; /** What the owner chose for them: they need no key. */ family?: { provider: ProviderId; model: string } | null; daily: number; used: number; minVersion: string; pc: boolean; devices: { id: string; kind: string; label: string; seen: string }[] | null; news: { id: string; title: string; body: string }[]; answers: { id: number; body: string; answer: string }[] }
type Cloud = { user: Session['user'] | null; access: Access | null; /** They came from the link in the mail for a new password. */ renewing: boolean; /** When everything was last the same everywhere. */ synced: number; trouble: string }

const kept = <T,>(k: string): T | null => { try { return JSON.parse(localStorage.getItem(k) ?? 'null') } catch { return null } }
let session = typeof localStorage === 'undefined' ? null : kept<Session>('iris-session')
let state: Cloud = { user: session?.user ?? null, access: session ? kept<Access>('iris-access') : null, renewing: false, synced: 0, trouble: '' }
const heard = new Set<() => void>()
export const getCloud = () => state
export function setCloud(p: Partial<Cloud>) { state = { ...state, ...p }; heard.forEach((f) => f()) }
export const useCloud = <T,>(pick: (c: Cloud) => T): T => useSyncExternalStore((f) => { heard.add(f); return () => void heard.delete(f) }, () => pick(state))

const SAYS: [RegExp, string][] = [
  [/invalid.*credential/i, 'E-posta ya da şifre yanlış.'],
  [/already (been )?registered|already exists/i, 'Bu e-postayla zaten bir hesap var. Giriş yapmayı dene.'],
  [/password.*(least|short|weak)|weak_password/i, 'Şifre çok kısa ya da kolay. En az 8 harf olsun.'],
  [/invalid.*email|validate email|email.*invalid/i, 'Bu e-posta adresi geçerli görünmüyor.'],
  [/not confirmed/i, 'Önce e-postana gelen bağlantıya tıkla.'],
  [/signups? (are |is )?(not allowed|disabled|closed)/i, 'Yeni hesaplar şu an kapalı.'],
  [/rate limit|too many|too-many/i, 'Çok fazla deneme oldu. Biraz bekle.'],
  [/different from the old/i, 'Yeni şifre eskisinden farklı olmalı.'],
  [/fetch|network|timed? ?out/i, 'İnternete ulaşamadım. Bağlantını kontrol et.'],
]
export const inWords = (e: unknown) => { const t = e instanceof Error ? e.message : String(e); return SAYS.find(([r]) => r.test(t))?.[1] ?? `Olmadı: ${t.slice(0, 160)}` }

async function post(path: string, body: unknown, token = KEY, method = 'POST') {
  const r = await fetch(URL_ + path, { method, headers: { apikey: KEY, authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) })
  const b = await r.json().catch(() => null)
  if (!r.ok) throw Object.assign(new Error(b?.msg ?? b?.message ?? b?.error_description ?? `HTTP ${r.status}`), { status: r.status })
  return b
}

function take(s: any) {
  session = { access_token: s.access_token, refresh_token: s.refresh_token, expires_at: s.expires_at ?? Math.floor(Date.now() / 1000) + s.expires_in, user: { id: s.user.id, email: s.user.email ?? '' } }
  localStorage.setItem('iris-session', JSON.stringify(session))
  if (state.user?.id !== session.user.id) setCloud({ user: session.user })
}

export function signOut() {
  const t = session?.access_token
  session = null
  localStorage.removeItem('iris-session')
  localStorage.removeItem('iris-access')
  if (t) void fetch(`${URL_}/auth/v1/logout?scope=local`, { method: 'POST', headers: { apikey: KEY, authorization: `Bearer ${t}` }, keepalive: true }).catch(() => {})
  setCloud({ user: null, access: null })
}

export const signIn = async (email: string, password: string) => take(await post('/auth/v1/token?grant_type=password', { email, password }))
/** False when a mail has to be confirmed first. */
export async function signUp(email: string, password: string): Promise<boolean> {
  const s = await post('/auth/v1/signup', { email, password })
  if (!s.access_token) return false
  take(s)
  return true
}
export const recover = (email: string) => post(`/auth/v1/recover?redirect_to=${encodeURIComponent(`${SITE}/app/`)}`, { email })
export async function newPassword(password: string) { await post('/auth/v1/user', { password }, await token(), 'PUT'); setCloud({ renewing: false }) }

/** Back from the link in the mail: what they need stands behind the # of the address. */
export async function fromLink() {
  const h = new URLSearchParams(location.hash.slice(1))
  if (!h.has('access_token')) return
  history.replaceState(null, '', location.pathname)
  try {
    const r = await fetch(`${URL_}/auth/v1/user`, { headers: { apikey: KEY, authorization: `Bearer ${h.get('access_token')}` } })
    if (!r.ok) return
    take({ access_token: h.get('access_token'), refresh_token: h.get('refresh_token'), expires_in: Number(h.get('expires_in')), user: await r.json() })
    setCloud({ renewing: h.get('type') === 'recovery' })
  } catch { /* an old link */ }
}

let renewing: Promise<void> | null = null
async function renew() {
  // Two tabs must not use the same refresh token: the one that comes later takes what the first one got.
  const go = async () => {
    const now = kept<Session>('iris-session')
    if (now && now.expires_at * 1000 - Date.now() > 60_000 && now.user.id === session?.user.id) { session = now; return }
    if (!session) throw new Error('signed-out')
    try {
      take(await post('/auth/v1/token?grant_type=refresh_token', { refresh_token: session.refresh_token }))
    } catch (e) {
      if ([400, 401, 403].includes((e as { status?: number }).status ?? 0)) signOut()
      throw e
    }
  }
  await (navigator.locks ? navigator.locks.request('iris-renew', go) : go())
}
async function token(): Promise<string> {
  if (!session) throw new Error('signed-out')
  if (session.expires_at * 1000 - Date.now() < 60_000) await (renewing ??= renew().finally(() => { renewing = null }))
  return session!.access_token
}

export const rpc = async <T = any>(name: string, args: Record<string, unknown> = {}): Promise<T> => post(`/rest/v1/rpc/${name}`, args, await token())

/** The server does something for them: asks an AI, searches, reads a page. */
export async function serve(what: string, body: unknown, headers: Record<string, string> = {}, signal?: AbortSignal): Promise<Response> {
  const r = await fetch(`${URL_}/functions/v1/iris/${what}`, { method: 'POST', headers: { apikey: KEY, authorization: `Bearer ${await token()}`, 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal })
  if (r.ok) return r
  const why = (await r.json().catch(() => null))?.error ?? ''
  throw new Error(r.status === 402 ? 'no-key' : `HTTP ${r.status}: ${why}`)
}

const device = () => { let d = localStorage.getItem('iris-device'); if (!d) localStorage.setItem('iris-device', (d = crypto.randomUUID())); return d }
const PHONE = /Android|iPhone|iPad/
export const deviceId = () => device()

/** Asks whether they may come in, and what is new. Without internet what was said last time counts. */
export async function hello(app: boolean): Promise<void> {
  const ua = navigator.userAgent
  const kind = app ? 'app' : PHONE.test(ua) ? 'phone' : 'web'
  const label = app ? 'Windows' : `${/Edg/.test(ua) ? 'Edge' : /Firefox/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'Tarayıcı'}, ${/iPhone|iPad/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'bilgisayar'}`
  const who = state.user?.id
  const [access, family] = await Promise.all([rpc<Access>('iris_hello', { p_device: device(), p_kind: kind, p_label: label, p_version: __VERSION__ }), rpc<Access['family']>('iris_mine').catch(() => state.access?.family)])
  access.family = family ?? null
  if (state.user?.id !== who) return
  localStorage.setItem('iris-access', JSON.stringify(access))
  setCloud({ access })
}

export const older = (a: string, b: string) => { const [x, y] = [a, b].map((v) => v.split('.').map(Number)); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0); return false }

/** What breaks is told to the owner: the message and where in the code, nothing they wrote. */
const told = new Set<string>()
export function tellError(e: unknown) {
  if (!session || told.size > 5) return
  const t = (e instanceof Error ? `${e.message}\n${(e.stack ?? '').split('\n').slice(0, 5).join('\n')}` : String(e)).replace(/data:[^\s)]{80,}/g, 'data:').slice(0, 1200)
  if (!t.trim() || told.has(t) || /ResizeObserver|Failed to fetch|signed-out/.test(t)) return
  told.add(t)
  void rpc('iris_say', { p_kind: 'error', p_body: t, p_version: __VERSION__ }).catch(() => {})
}
