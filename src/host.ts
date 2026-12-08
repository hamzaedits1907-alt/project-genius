// Everything that leaves the page goes through here. In a plain browser (design work) saved data
// falls back to localStorage and the rest reports that it needs the app.
import { Channel, invoke, isTauri } from '@tauri-apps/api/core'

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

export const inApp = isTauri()

const need = () => Promise.reject(new Error('Bu özellik sadece Iris uygulamasında çalışır.'))
const call = <T>(cmd: string, args?: Record<string, unknown>): Promise<T> => (inApp ? invoke<T>(cmd, args) : need())

export const host = {
  hasKey: (provider: string) => (inApp ? call<boolean>('has_key', { provider }) : Promise.resolve(true)),
  setKey: (provider: string, value: string) => call<void>('set_key', { provider, value }),
  cancel: (id: string) => call<void>('cancel', { id }),
  aiStream(id: string, provider: string, body: unknown, onData: (json: string) => void): Promise<void> {
    if (!inApp) return need()
    const ch = new Channel<string>()
    ch.onmessage = onData
    return call('ai_stream', { id, provider, body, onData: ch })
  },
  webSearch: (query: string) => call<string>('web_search', { query }),
  webRead: (url: string) => call<string>('web_read', { url }),
  openUrl: (url: string) => (inApp ? call<void>('open_url', { url }) : Promise.resolve()),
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
  makeImage: (prompt: string) => call<string>('make_image', { prompt }),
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
  saveDocument: (name: string, kind: string, content: string) => call<string>('save_document', { name, kind, content }),
  notify: (title: string, body: string) => call<void>('notify', { title, body }),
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
  load: (name: string) => (inApp ? call<string | null>('load', { name }) : Promise.resolve(localStorage.getItem('iris-' + name))),
  save: (name: string, json: string) => (inApp ? call<void>('save', { name, json }) : Promise.resolve(localStorage.setItem('iris-' + name, json))),
  remove: (name: string) => (inApp ? call<void>('remove', { name }) : Promise.resolve(localStorage.removeItem('iris-' + name))),
}
