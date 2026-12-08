// Everything that leaves the page goes through here. In a plain browser (design work) saved data
// falls back to localStorage and the rest reports that it needs the app.
import { Channel, invoke, isTauri } from '@tauri-apps/api/core'
import { getCloud, rpc, serve } from './cloud'

/** left, top, right, bottom in thousandths of the screen */
export type Box = [number, number, number, number]
/** Something on the screen that can be pointed at. */
export type Thing = { kind: string; name: string; at: Box }
export type Mark = { style: 'box' | 'arrow' | 'underline' | 'spotlight'; at: Box; text?: string; nr?: number }
export type Drawing = { marks: Mark[] }

export type Account = 'iris' | 'google'
export type Person = { name: string; email: string }
export type MailFolder = { id: string; name: string; role: string | null; unread: number }
export type MailRow = { uid: number; from: Person | null; to: Person | null; subject: string; date: number; seen: boolean; starred: boolean; preview: string }
export type MailFull = { from: Person | null; replyTo: Person | null; to: Person[]; cc: Person[]; subject: string; date: number; messageId: string | null; html: string | null; text: string; files: { index: number; name: string; size: number }[] }
export type MailDraft = { to: string; cc: string; subject: string; text: string; inReplyTo?: string; files?: { name: string; mime: string; data: string }[] }
export type MailServer = { email: string; password: string; imap: string; smtp: string; smtpPort: number }

export type PageThing = { kind: string; name: string; value?: string; options?: string[]; secret?: boolean; search?: boolean; submits?: boolean; file?: boolean; to?: string }
/** A page in Iris's own browser. */
export type Page = { url: string; title: string; text: string; more: number; secret: boolean; things: PageThing[] }

/** What is in a window of a program. */
export type Inside = { exe: string; title: string; text: string; things: { kind: string; name: string; value?: string; secret?: boolean }[] }

// The website opened in one of Iris's own windows is still the website: it may not reach the computer.
export const inApp = isTauri() && import.meta.env.VITE_WEB !== '1'
/** Iris in a browser or on a phone, for people. */
export const onWeb = !inApp && import.meta.env.VITE_WEB === '1'
/** People have to be signed in and let in. Not while Iris itself is being built. */
export const gated = onWeb || (inApp && (import.meta.env.PROD || import.meta.env.VITE_GATE === '1'))
/** Whether this is the Iris that works by itself: the one on the computer, or the only one they have. */
export const leads = () => !onWeb || !getCloud().access?.pc

// Several people can use one computer: each has their own things. The first one's carry no name.
let space = ''
export const setSpace = (s: string) => { space = s }
const BLOB = /^(image|app|state)-/
const spaced = (name: string) => (BLOB.test(name) ? name : space + name)

// A browser's small store holds five megabytes, this one far more.
let base: Promise<IDBDatabase> | undefined
const db = () => (base ??= new Promise((ok, no) => {
  const r = indexedDB.open('iris', 1)
  r.onupgradeneeded = () => void r.result.createObjectStore('d')
  r.onsuccess = () => ok(r.result)
  r.onerror = () => no(r.error)
}))
async function kv<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const t = (await db()).transaction('d', mode)
  const r = f(t.objectStore('d'))
  return new Promise((ok, no) => { t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => no(t.error) })
}
const disk = {
  get: (n: string) => (inApp ? call<string | null>('load', { name: n }) : onWeb ? kv<string | undefined>('readonly', (s) => s.get(n)).then((v) => v ?? null) : Promise.resolve(localStorage.getItem('iris-' + n))),
  set: (n: string, v: string) => (inApp ? call<void>('save', { name: n, json: v }) : onWeb ? kv('readwrite', (s) => s.put(v, n)).then(() => {}) : Promise.resolve(localStorage.setItem('iris-' + n, v))),
  del: (n: string) => (inApp ? call<void>('remove', { name: n }) : onWeb ? kv('readwrite', (s) => s.delete(n)).then(() => {}) : Promise.resolve(localStorage.removeItem('iris-' + n))),
}
let onSaved: (name: string) => void = () => {}
/** Told the name of everything that is saved or removed here. */
export const whenSaved = (f: typeof onSaved) => { onSaved = f }

const own = (provider: string) => localStorage.getItem(`iris-key-${provider}`) ?? ''
const running = new Map<string, AbortController>()
/** An answer by way of the server: in a browser, or without a key of their own. */
async function cloudStream(id: string, provider: string, body: unknown, onData: (json: string) => void) {
  const stop = new AbortController()
  running.set(id, stop)
  try {
    const key = inApp ? '' : own(provider)
    const r = await serve('ai', { provider, body }, key ? { 'x-iris-key': key } : {}, stop.signal)
    const reader = r.body!.pipeThrough(new TextDecoderStream()).getReader()
    for (let rest = ''; ; ) {
      const { done, value } = await reader.read()
      if (done) return
      const lines = (rest + value).split('\n')
      rest = lines.pop()!
      for (const l of lines) {
        const data = l.startsWith('data:') ? l.slice(5).trim() : ''
        if (data === '[DONE]') return void reader.cancel()
        if (data) onData(data)
      }
    }
  } catch (e) {
    throw stop.signal.aborted ? new Error('cancelled') : e instanceof TypeError ? new Error('error sending') : e
  } finally {
    if (running.get(id) === stop) running.delete(id)
  }
}
const served = (what: string, body: unknown) => serve(what, body, { ...(own('tavily') ? { 'x-iris-search': own('tavily') } : {}), ...(what === 'image' && own('nvidia') ? { 'x-iris-key': own('nvidia') } : {}) }).then((r) => r.json()).then((j) => j.text as string)

function download(name: string, kind: string, content: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([content], { type: kind === 'csv' ? 'text/csv' : 'text/html' }))
  a.download = `${name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'belge'}.${kind}`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  return a.download
}

const need = () => Promise.reject(new Error('Bu özellik sadece Iris uygulamasında çalışır.'))
const call = <T>(cmd: string, args?: Record<string, unknown>): Promise<T> => (inApp ? invoke<T>(cmd, args) : need())

export const host = {
  hasKey: (provider: string) => (inApp ? call<boolean>('has_key', { provider }) : Promise.resolve(onWeb ? !!own(provider) : true)),
  setKey: (provider: string, value: string): Promise<void> => (onWeb ? Promise.resolve(value.trim() ? localStorage.setItem(`iris-key-${provider}`, value.trim()) : localStorage.removeItem(`iris-key-${provider}`)) : call<void>('set_key', { provider, value })),
  cancel: (id: string) => { running.get(id)?.abort(); return inApp ? call<void>('cancel', { id }) : Promise.resolve() },
  async aiStream(id: string, provider: string, body: unknown, onData: (json: string) => void): Promise<void> {
    if (onWeb || (inApp && (getCloud().access?.family?.provider === provider || (provider === 'nvidia' && getCloud().access?.shared)) && !(await call<boolean>('has_key', { provider })))) return cloudStream(id, provider, body, onData)
    if (!inApp) return need()
    const ch = new Channel<string>()
    ch.onmessage = onData
    return call('ai_stream', { id, provider, body, onData: ch })
  },
  webSearch: (query: string) => (onWeb ? served('search', { query }) : call<string>('web_search', { query })),
  webRead: (url: string) => (onWeb ? served('read', { url }) : call<string>('web_read', { url })),
  openUrl: (url: string) => (inApp ? call<void>('open_url', { url }) : Promise.resolve(void (/^https?:/.test(url) && window.open(url, '_blank', 'noopener')))),
  look: () => call<{ image: string; things: Thing[] }>('look'),
  draw: (drawing: Drawing) => call<void>('draw', { drawing }),
  takeDrawings: () => call<Drawing[]>('take_drawings'),
  clearScreen: () => call<void>('clear_screen'),
  showMain: () => call<void>('show_main'),
  islandOpen: () => call<void>('island_open'),
  selected: () => call<[string, 'selected' | 'copied'] | null>('selected'),
  floats: (island: boolean, pet: boolean) => (inApp ? call<void>('floats', { island, pet }) : Promise.resolve()),
  floatSolid: (parts: number[][]) => (inApp ? call<void>('float_solid', { parts }) : Promise.resolve()),
  floatAlive: () => (inApp ? call<void>('float_alive') : Promise.resolve()),
  floatMove: (x: number, y: number) => (inApp ? call<void>('float_move', { x, y }) : Promise.resolve()),
  musicCover: () => call<string | null>('music_cover'),
  wake: (on: boolean) => (inApp ? call<void>('wake', { on }) : Promise.resolve()),
  stay: (background: boolean, autostart: boolean) => (inApp ? call<void>('stay', { background, autostart }) : Promise.resolve()),
  openApp: (name: string) => call<string>('open_app', { name }),
  mediaKey: (action: string, times: number) => call<void>('media_key', { action, times }),
  findFiles: (words: string) => call<string[]>('find_files', { words }),
  openFile: (path: string) => call<void>('open_file', { path }),
  makeImage: (prompt: string) => onWeb ? served('image', { prompt }) : call<string>('make_image', { prompt }),
  hear: (wav: string) => call<string>('voice_hear', { wav }),
  say: (text: string, voice: string) => call<string>('voice_say', { text, voice }),
  browserOpen: (url: string) => call<Page>('browser_open', { url }),
  browserRead: (from: number) => call<Page>('browser_read', { from }),
  browserDo: (action: string, nr: number, name: string, text: string) => call<Page>('browser_do', { action, nr, name, text }),
  browserSearch: (nr: number) => call<Page>('browser_search', { nr }),
  browserSend: (nr: number, name: string, text: string) => call<Page>('browser_send', { nr, name, text }),
  browserShot: () => call<string>('browser_shot'),
  browserShow: (on: boolean) => call<void>('browser_show', { on }),
  browserClear: () => call<void>('browser_clear'),
  programList: () => call<{ id: string; exe: string; title: string }[]>('program_list'),
  programRead: (id: string) => call<Inside>('program_read', { id }),
  programDo: (id: string, nr: number, name: string, action: string, text: string) => call<Inside>('program_do', { id, nr, name, action, text }),
  phoneSend: (topic: string, title: string, text: string, buttons: [string, string][]) => call<void>('phone_send', { topic, title, text, buttons }),
  phoneAnswers: (topic: string, since: number) => call<string[]>('phone_answers', { topic, since }),
  userBusy: () => (inApp ? call<boolean>('user_busy') : Promise.resolve(false)),
  saveDocument: (name: string, kind: string, content: string) => onWeb ? Promise.resolve(download(name, kind, content)) : call<string>('save_document', { name, kind, content }),
  notify: async (title: string, body: string) => {
    if (inApp) return call<void>('notify', { title, body })
    if (onWeb && document.hidden && Notification?.permission === 'granted') new Notification(title, { body, icon: 'icon.svg' })
  },
  updateCheck: () => (inApp ? call<string | null>('update_check') : Promise.resolve(null)),
  updateInstall: () => call<void>('update_install'),
  pickWorkspace: () => call<string | null>('pick_workspace'),
  workspace: () => (inApp ? call<string | null>('workspace') : Promise.resolve(null)),
  wsList: () => call<string[]>('ws_list'),
  wsRead: (path: string) => call<string>('ws_read', { path }),
  wsWrite: (path: string, content: string) => call<void>('ws_write', { path, content }),
  wsRun: (id: string, command: string) => call<string>('ws_run', { id, command }),
  googleStatus: () => call<{ client: boolean; email: string | null }>('google_status'),
  googleSetup: () => call<boolean>('google_setup'),
  googleConnect: () => call<string>('google_connect'),
  googleCalendar: <T>(method: string, id: string | null, query?: Record<string, string>, body?: unknown) => call<T>('google_calendar', { method, id, query, body }),
  mailAccount: (account: Account) => call<string | null>('mail_account', { account }),
  mailConnect: (server: MailServer) => call<void>('mail_connect', { server }),
  mailDisconnect: (account: Account) => call<void>('mail_disconnect', { account }),
  mailFolders: (account: Account) => call<MailFolder[]>('mail_folders', { account }),
  mailList: (account: Account, folder: string, query: string, skip: number) => call<{ total: number; items: MailRow[] }>('mail_list', { account, folder, query, skip }),
  mailRead: (account: Account, folder: string, uid: number) => call<MailFull>('mail_read', { account, folder, uid }),
  mailFlag: (account: Account, folder: string, uid: number, name: 'seen' | 'starred', on: boolean) => call<void>('mail_flag', { account, folder, uid, name, on }),
  mailMove: (account: Account, folder: string, uid: number, to: string) => call<void>('mail_move', { account, folder, uid, to }),
  mailSaveFile: (account: Account, folder: string, uid: number, index: number) => call<boolean>('mail_save_file', { account, folder, uid, index }),
  mailSend: (account: Account, name: string, draft: MailDraft) => call<void>('mail_send', { account, name, draft }),
  async load(name: string): Promise<string | null> {
    const v = await disk.get(spaced(name))
    if (v != null || !gated || !BLOB.test(name) || name.startsWith('state-')) return v
    // Made on another device.
    const far = await rpc<string | null>('iris_get', { p_name: name }).catch(() => null)
    if (far != null) await disk.set(name, far).catch(() => {})
    return far
  },
  save: (name: string, json: string) => disk.set(spaced(name), json).then(() => onSaved(name)),
  remove: (name: string) => disk.del(spaced(name)).then(() => onSaved(name)),
  /** For what came from another device: it must not be sent back. */
  quiet: { load: (name: string) => disk.get(spaced(name)), save: (name: string, json: string) => disk.set(spaced(name), json), remove: (name: string) => disk.del(spaced(name)) },
}
