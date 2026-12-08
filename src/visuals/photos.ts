// Real photographs for the pages Iris builds, from Wikimedia Commons: free to use when the photographer is named.
import { ask, textOf, type ProviderId } from '../ai'

export type Photo = { data: string; by: string }
type Found = { thumb: string; url: string; by: string }

const FREE = /^(cc0|cc by(-sa)? \d|public domain|pd|no restrictions)/i
const plain = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/&[a-z#\d]+;/gi, ' ').replace(/\s+/g, ' ').trim()

export async function search(words: string): Promise<Found[]> {
  const q = new URLSearchParams({ action: 'query', format: 'json', origin: '*', generator: 'search', gsrsearch: `${words} filemime:jpeg filew:>1300 -map -scan -logo`, gsrnamespace: '6', gsrlimit: '10', prop: 'imageinfo', iiprop: 'url|size|extmetadata', iiurlwidth: '1280', iiextmetadatafilter: 'LicenseShortName|Artist' })
  const r = await fetch(`https://commons.wikimedia.org/w/api.php?${q}`, { signal: AbortSignal.timeout(12_000) })
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  const pages = Object.values<any>((await r.json()).query?.pages ?? {}).sort((a, b) => a.index - b.index)
  return pages.flatMap((p) => {
    const i = p.imageinfo?.[0]
    const licence = i?.extmetadata?.LicenseShortName?.value ?? ''
    if (!/^https:..(upload|thumb).wikimedia.org./.test(i?.thumburl ?? '') || !FREE.test(licence) || i.width / i.height > 2.2 || i.height / i.width > 1.8) return []
    return [{ url: i.thumburl.split('?')[0], thumb: i.thumburl.split('?')[0].replace(/\/1280px-/, '/330px-'), by: `${plain(i.extmetadata?.Artist?.value ?? '').slice(0, 60) || 'Wikimedia Commons'} (${licence})` }]
  })
}

const bitmap = async (url: string) => {
  const r = await fetch(url, { signal: AbortSignal.timeout(15_000) })
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  return r.blob()
}
/** Small enough that a whole page with six of them can be kept in step between devices. */
async function light(b: Blob): Promise<Blob> {
  try {
    const i = await createImageBitmap(b)
    const k = Math.min(1, 1100 / Math.max(i.width, i.height))
    const c = document.createElement('canvas')
    ;[c.width, c.height] = [Math.round(i.width * k), Math.round(i.height * k)]
    c.getContext('2d')!.drawImage(i, 0, 0, c.width, c.height)
    for (const q of [0.72, 0.55, 0.4]) {
      const small = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', q))
      if (small && (small.size < 170_000 || q === 0.4)) return small.size < b.size ? small : b
    }
  } catch { /* then as it is */ }
  return b
}
const address = (b: Blob) => new Promise<string>((ok, no) => { const f = new FileReader(); f.onload = () => ok(String(f.result)); f.onerror = no; f.readAsDataURL(b) })

/** The candidates side by side, to be looked at at once. */
async function sheet(found: Found[]): Promise<{ data: string; left: Found[] }> {
  const got = (await Promise.all(found.map(async (f) => { try { return { f, i: await createImageBitmap(await bitmap(f.thumb)) } } catch { return null } }))).filter((x) => x !== null)
  const c = document.createElement('canvas')
  ;[c.width, c.height] = [Math.max(1, got.length) * 260, 230]
  const g = c.getContext('2d')!
  g.font = '600 24px sans-serif'
  got.forEach(({ i }, n) => {
    const k = Math.min(256 / i.width, 196 / i.height)
    g.drawImage(i, n * 260, 34, i.width * k, i.height * k)
    g.fillStyle = '#fff'
    g.fillText(String(n + 1), n * 260 + 6, 26)
  })
  return { data: c.toDataURL('image/jpeg', 0.8), left: got.map((x) => x.f) }
}

/** One photograph for each wish; what cannot be had is missing. */
export async function photos(wishes: string[], about: string, ai: { id: string; provider: ProviderId; model: string }): Promise<(Photo | null)[]> {
  const taken = new Set<string>()
  const one = async (wish: string, again = false): Promise<Photo | null> => {
    try {
      let found = await search(wish)
      // Many words find nothing: the last ones are the least important.
      for (let w = wish.split(' '); found.length < 3 && w.length > 1;) { w = w.slice(0, -1); found = [...found, ...await search(w.join(' '))] }
      found = found.filter((f, i) => !taken.has(f.url) && found.findIndex((x) => x.url === f.url) === i).slice(0, 8)
      if (!found.length) return null
      let best: Found | undefined = found[0]
      try {
        const s = await sheet(found)
        const said = textOf(await ask({ ...ai, quick: true, system: 'You choose photographs for websites.', messages: [{ role: 'user', content: [{ type: 'text', text: `Photographs side by side, numbered from the left. The page: ${about.slice(0, 300)}\nWanted here: ${wish}\nWhich is the most beautiful and fitting (one sharp, well lit, modern photograph; no collage, no old scan, no name or logo of another business, no writing over it, no posing strangers)? Answer with the number only. 0 if none of them would look right on this page.` }, { type: 'image_url', image_url: { url: s.data } }] }], tools: [], onUpdate: () => {} }))
        const n = Number(said.match(/\d/)?.[0] ?? 1)
        best = n ? s.left[n - 1] ?? found[0] : undefined
      } catch (e) { if (e instanceof Error && e.message === 'cancelled') throw e }
      if (!best && wish.includes(' ') && !again) return one(wish.split(' ').slice(0, -1).join(' '), true)
      if (!best || taken.has(best.url)) return null
      taken.add(best.url)
      return { data: await address(await light(await bitmap(best.url))), by: best.by }
    } catch (e) { if (e instanceof Error && e.message === 'cancelled') throw e; return null }
  }
  return Promise.all(wishes.slice(0, 6).map((w) => one(w)))
}
