import { host, type Page } from './host'
import { approve, getState, patch, saveSettings } from './store'
import type { Result } from './tools'

/** Words on things that commit the person to something. */
export const COMMITS = /sat[ıi]n|sipari|öde|onayla|gönder|paylaş|yayınla|(^|\s)sil|kaldır|abone|kay[ıi]t|kaydol|üye ol|rezerv|başvur|kabul|oturum aç|giriş yap|\b(buy|order|pay|check ?out|purchase|confirm|send|submit|post|publish|delete|remove|subscribe|sign|register|book|apply|accept|agree|log ?in|continue with)|bestell|kauf|bezahl|senden|löschen|buchen|bewerb|akzept|zustimm|anmeld/i

/** Saying no to cookies commits to nothing. */
const REFUSES = /^(tümünü reddet|hepsini reddet|çerezleri reddet|(sadece|yalnızca) (gerekli|zorunlu).{0,20}|alle ablehnen|nur notwendige.{0,20}|nur erforderliche.{0,20}|(reject|decline|refuse) all( cookies)?|(only )?necessary( cookies)?( only)?)$/i

const siteOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, '') } catch { return '' } }

let page: Page | null = null
/** What was typed on this page, for the question before it is sent off. */
let typed: string[] = []
/** Sites this job may click on. */
let allowed = new Set<string>()

const show = (p: Page) => `${p.title}\n${p.url}\n${p.secret ? 'THIS PAGE HAS PRIVATE FIELDS (password, card). Only the person may fill them: use hand_over if that is needed.\n' : ''}\n${p.text}${p.more ? `\n[${p.more} more characters: read with from]` : ''}\n\nThings you can use:\n${p.things.map((t, i) => (t.name || t.kind === 'field' ? `${i} ${t.kind} "${t.name}"${t.value ? ` = "${t.value}"` : ''}${t.options ? ` options: ${t.options.join(' | ')}` : ''}${t.search ? ' (search box)' : ''}` : '')).filter(Boolean).join('\n')}`

const seen = (p: Page): Result => {
  if (page?.url.split('#')[0] !== p.url.split('#')[0]) typed = []
  page = p
  const b = getState().browsing
  if (b) patch({ browsing: { ...b, url: p.url, title: p.title } })
  return { text: show(p) }
}

export function takeOver() {
  const b = getState().browsing
  if (!b) return
  patch({ browsing: { ...b, held: true } })
  void host.browserShow(true).catch(() => {})
}
export function handBack() {
  const b = getState().browsing
  if (b) patch({ browsing: { ...b, held: false } })
  void host.browserShow(false).catch(() => {})
}

let line: Promise<unknown> = Promise.resolve()
/** Searches the web. When the search service has had enough of us, Iris looks it up in its own browser, as a person would. */
export async function search(query: string): Promise<string> {
  try {
    return await host.webSearch(query)
  } catch (e) {
    if (!/busy/.test(String(e)) || getState().settings.rules.browser === 'block') throw e
    const mine = line.then(() => lookUp(query))
    line = mine.catch(() => {})
    return mine
  }
}
async function lookUp(query: string): Promise<string> {
    if (getState().browsing) return 'The search service is busy. Search in your browser instead: open https://www.google.com/search?q=... If another job has it, wait or carry on with what you know.'
    patch({ browsing: { by: 'search', url: '', title: '' } })
    try {
      const open = () => host.browserOpen(`https://www.google.com/search?q=${encodeURIComponent(query)}`)
      let p = await open()
      const no = p.things.findIndex((t) => REFUSES.test(t.name.trim()))
      if (no >= 0) {
        await host.browserDo('click', no, p.things[no].name, '')
        p = await open()
      }
      const links = p.things.filter((t) => t.to && t.name && !/(^|\.)google\./.test(siteOf(t.to)))
      return `${p.text.slice(0, 5000)}\n\nLinks:\n${links.slice(0, 15).map((t) => `${t.name}: ${t.to}`).join('\n')}`
    } finally {
      leaveBrowser('search')
    }
}

/** The job is over: the browser is free again. */
export function leaveBrowser(by: string) {
  if (getState().browsing?.by !== by) return
  patch({ browsing: null })
  page = null
  typed = []
  allowed = new Set()
  void host.browserShow(false).catch(() => {})
}

export async function browse(a: Record<string, any>, by: string, mayGo: (what: string) => Promise<boolean>): Promise<Result> {
  const { settings: s, browsing } = getState()
  const no = { text: 'The person said no. Do not try again; carry on without it.' }
  const blocked = { text: 'The person has blocked this site.' }
  if (s.rules.browser === 'block') return { text: 'The person does not allow the browser. Use web_search and read_page.' }
  if (browsing && browsing.by !== by) return { text: 'Another job of yours is using the browser. Use web_search and read_page, or try again later.' }
  if (!browsing) patch({ browsing: { by, url: '', title: '' } })

  if (browsing?.held) {
    while (getState().browsing?.held && getState().browsing?.by === by) await new Promise((r) => setTimeout(r, 300))
    if (getState().browsing?.by !== by) return no
    if (page) return { text: `The person used the browser themselves meanwhile. What you wanted to do was NOT done. This is the page now:\n${seen(await host.browserRead(0)).text}` }
  }

  if (a.action === 'open') {
    const url = String(a.url ?? '')
    if (s.sites[siteOf(/^\w+:/.test(url) ? url : `https://${url}`)] === 'block') return blocked
    return (await mayGo(url)) ? seen(await host.browserOpen(url)) : no
  }
  if (!page) return { text: 'Open a page first.' }
  if (a.action === 'read') return seen(await host.browserRead(Math.max(Math.floor(Number(a.from)) || 0, 0)))
  if (a.action === 'look') return { text: 'A picture of the page follows.', image: await host.browserShot() }
  if (a.action === 'hand_over') {
    const yes = await approve({ title: 'Burada sana ihtiyacım var', detail: `${siteOf(page.url)}: ${String(a.text ?? 'Giriş yapman gerekiyor.').slice(0, 200)} Yazdıklarını ben görmem.`, yes: 'Hallettim, devam et', browser: true }, by)
    await host.browserShow(false).catch(() => {})
    return yes ? seen(await host.browserRead(0)) : no
  }
  if (a.action === 'back' || a.action === 'scroll') return seen(await host.browserDo(a.action, 0, '', String(a.text ?? '')))

  const nr = Number(a.nr)
  const t = page.things[nr]
  if (!t) return { text: 'There is no thing with that number; read the page again.' }
  if (t.secret || t.file) return { text: 'Only the person may do that: use hand_over.' }
  const site = siteOf(page.url)
  if (s.sites[site] === 'block') return blocked
  if (t.kind === 'link' && t.to && a.action === 'click' && !COMMITS.test(t.name)) {
    if (s.sites[siteOf(t.to)] === 'block') return blocked
    return (await mayGo(t.to)) ? seen(await host.browserOpen(t.to)) : no
  }
  if (a.action === 'click' && REFUSES.test(t.name.trim()) && !typed.length) return seen(await host.browserDo('click', nr, t.name, ''))
  const text = String(a.text ?? '')
  if (a.action === 'type' && t.search) {
    if (!(await mayGo(`${site}: ${text}`))) return no
    const p = await host.browserDo('type', nr, t.name, text)
    const at = p.things.findIndex((x) => x.search && x.name === t.name)
    return seen(at < 0 ? p : await host.browserSearch(at))
  }
  // Everything else acts on a site, so the person decides once per site.
  if (s.rules.browser === 'ask' && !allowed.has(site) && s.sites[site] !== 'allow') {
    const always = () => saveSettings({ sites: { ...getState().settings.sites, [site]: 'allow' } })
    if (!(await approve({ title: `${site} sitesinde tıklayıp yazayım mı?`, detail: 'Göndermeden, almadan ya da silmeden önce yine sorarım.', yes: 'İzin ver', always: 'Bu sitede hep', onAlways: always }, by))) return no
    allowed.add(site)
  }
  if (a.action === 'send') {
    if (!text.trim()) return { text: 'What should it say? Give text.' }
    if (!(await mayGo(`${site}: ${text}`))) return no
    const p = await host.browserDo('type', nr, t.name, text)
    seen(p)
    const image = await host.browserShot().catch(() => undefined)
    const risk = site === 'discord.com' ? ' Discord, hesabın otomatik kullanılmasına izin vermiyor ve fark ederse hesabını kapatabilir.' : ''
    if (!(await approve({ title: 'Bu mesajı göndereyim mi?', detail: `${t.name || p.title}, ${site}.${risk}`, code: text, image, yes: 'Gönder' }, by))) {
      await host.browserDo('type', nr, t.name, '').catch(() => {})
      return no
    }
    const sent = seen(await host.browserSend(nr, t.name, text))
    typed = []
    return { text: `Enter was pressed. Only if the message now stands in the conversation below was it sent; do not send it twice.\n\n${sent.text}` }
  }
  if (a.action === 'type' || a.action === 'select') {
    if (!(await mayGo(`${site}: ${text}`))) return no
    const r = seen(await host.browserDo(a.action, nr, t.name, text))
    typed = [...typed.filter((x) => !x.startsWith(`${t.name}: `)), `${t.name}: ${text}`]
    return r
  }
  if (a.action !== 'click') return { text: 'action must be open, read, click, type, send, select, scroll, back, look or hand_over.' }
  if (t.submits || COMMITS.test(t.name) || (typed.length && t.kind === 'button')) {
    const image = await host.browserShot().catch(() => undefined)
    if (!(await approve({ title: `“${t.name || 'Bu tuş'}” tuşuna basayım mı?`, detail: `${site}: ${page.title}`, code: typed.join('\n') || undefined, image, yes: 'Bas' }, by))) return no
  }
  return seen(await host.browserDo('click', nr, t.name, ''))
}
