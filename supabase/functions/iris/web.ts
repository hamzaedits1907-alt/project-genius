// Reading the web for people whose Iris runs in a browser. Kept apart so that it can be tested.

/** Addresses that are never fetched: this machine, private networks and everything reserved. */
export function forbidden(ip: string): boolean {
  if (ip.includes(':')) {
    const v4 = ip.match(/(\d+\.\d+\.\d+\.\d+)$/)?.[1]
    if (v4) return forbidden(v4)
    // Only ordinary public addresses, and not those that carry an IPv4 address inside them.
    return !/^[23]/i.test(ip) || /^(2002|2001:(0{0,4}:|db8:|:))/i.test(ip)
  }
  const [a, b, c] = ip.split('.').map(Number)
  if (![a, b, c].every((n) => n >= 0 && n < 256)) return true
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)))) || (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) || (a === 203 && b === 0 && c === 113)
}

export function check(raw: string): URL {
  const u = new URL(raw)
  const host = u.hostname.toLowerCase().replace(/\.$/, '')
  if (!/^https?:$/.test(u.protocol) || u.username || u.password || !['', '80', '443'].includes(u.port)) throw new Error('that address cannot be read')
  // The address parser turns every spelling of a number into this one.
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host) ? forbidden(host) : host.startsWith('[') ? forbidden(host.slice(1, -1)) : !host.includes('.') || /\.(local|localhost|internal|home|lan|arpa)$/.test(host)) throw new Error('that address cannot be read')
  return u
}

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', uuml: 'ü', Uuml: 'Ü', ouml: 'ö', Ouml: 'Ö', ccedil: 'ç', Ccedil: 'Ç' }
export const unescape = (s: string) => s.replace(/&(#x?[\da-f]+|\w+);/gi, (m, e: string) => {
  if (e[0] !== '#') return ENT[e] ?? m
  const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
  return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''
})

export function toText(html: string): { title: string; text: string } {
  const title = unescape(html.match(/<title[^>]*>([^<]{0,300})/i)?.[1] ?? '').trim()
  const text = unescape(
    html
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<(script|style|noscript|svg|template|head|nav|footer|iframe)\b[\s\S]*?<\/\1\s*>/gi, ' ')
      .replace(/<(br|\/p|\/div|\/li|\/tr|\/h[1-6]|\/section|\/article)[^>]*>/gi, '\n')
      .replace(/<li[^>]*>/gi, '- ')
      .replace(/<[^>]+>/g, ' '),
  )
  return { title, text: text.replace(/[ \t\r\f]+/g, ' ').replace(/ ?\n[\n ]*/g, '\n').trim() }
}

/** The results page of DuckDuckGo without scripts. */
export function readResults(html: string): { title: string; url: string; text: string }[] {
  return html.split(/class="result__title"/).slice(1).flatMap((part) => {
    const a = part.match(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/)
    if (!a || part.slice(0, 200).includes('y.js')) return []
    const raw = unescape(a[1])
    const url = raw.includes('uddg=') ? decodeURIComponent(raw.match(/uddg=([^&]+)/)![1]) : raw
    if (!/^https?:/.test(url)) return []
    return [{ title: toText(a[2]).text, url, text: toText(part.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/a>/)?.[1] ?? '').text }]
  }).slice(0, 8)
}
