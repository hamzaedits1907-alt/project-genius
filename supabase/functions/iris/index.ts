// What Iris in a browser cannot do itself: reach the AI providers (they refuse browsers), search and read the web.
// Whoever calls must be signed in and let in; the database decides that, with the caller's own token.
// Keeps nothing: no question, no answer, no key.
import { check, forbidden, readResults, toText } from './web.ts'

const ENDPOINT: Record<string, string> = {
  nvidia: 'https://integrate.api.nvidia.com/v1/chat/completions',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
  openai: 'https://api.openai.com/v1/chat/completions',
  anthropic: 'https://api.anthropic.com/v1/chat/completions',
  xai: 'https://api.x.ai/v1/chat/completions',
}
/** What may be used on the owner's key. */
const SHARED = /^nvidia\/nemotron-3/
// No cookies are involved, only a token the caller must hold, so any page may ask.
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, apikey, content-type, x-iris-key, x-iris-search', 'access-control-max-age': '86400' }
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json' } })
class No extends Error { constructor(public status: number, message: string) { super(message) } }

async function use(req: Request, kind: string) {
  const r = await fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/rpc/iris_use`, {
    method: 'POST', body: JSON.stringify({ p_kind: kind }),
    headers: { apikey: req.headers.get('apikey') || Deno.env.get('SUPABASE_ANON_KEY')!, authorization: req.headers.get('authorization') ?? '', 'content-type': 'application/json' },
  })
  const b = await r.json().catch(() => ({}))
  if (!r.ok) throw new No(b.message === 'locked' ? 403 : 401, b.message === 'locked' ? 'locked' : 'signed-out')
  if (!b.ok) throw new No(b.why === 'no-key' ? 402 : 429, b.why)
  return b as { family?: boolean }
}

/** The owner's key for the family. Only this function's own role can read it. */
async function family(): Promise<{ provider: string; model: string; key: string } | undefined> {
  const role = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const r = await fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/iris_family?select=provider,model,key`, { headers: { apikey: role, authorization: `Bearer ${role}` } })
  return r.ok ? (await r.json())[0] : undefined
}

async function get(raw: string, init: RequestInit = {}): Promise<{ url: string; status: number; type: string; body: string }> {
  let url = check(raw)
  for (let i = 0; i < 5; i++) {
    // shortcut: the name is looked up once more by fetch itself; a resolver that changes its answer in between could slip through. Nothing private is reachable from here.
    if (!/^[\d.]+$|^\[/.test(url.hostname)) {
      const ips = (await Promise.all((['A', 'AAAA'] as const).map((t) => Deno.resolveDns(url.hostname, t).catch(() => [] as string[])))).flat()
      if (!ips.length || ips.some(forbidden)) throw new No(400, 'that address cannot be read')
    }
    const r = await fetch(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(15_000), headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36', 'accept-language': 'tr,en;q=0.8', accept: 'text/html,application/json,text/plain,*/*;q=0.5' } })
    const to = r.headers.get('location')
    if (r.status >= 300 && r.status < 400 && to) { await r.body?.cancel(); url = check(new URL(to, url).href); continue }
    const type = r.headers.get('content-type') ?? ''
    if (!/text|json|xml/.test(type)) { await r.body?.cancel(); throw new No(415, 'that is not a page with text') }
    const reader = r.body!.getReader()
    const parts: Uint8Array[] = []
    for (let n = 0; n < 1_500_000; ) { const { done, value } = await reader.read(); if (done) break; parts.push(value); n += value.length }
    void reader.cancel().catch(() => {})
    const bytes = new Uint8Array(await new Blob(parts as BlobPart[]).arrayBuffer())
    const set = type.match(/charset=([\w-]+)/)?.[1] ?? new TextDecoder('latin1').decode(bytes.slice(0, 2048)).match(/charset=["']?([\w-]+)/)?.[1] ?? 'utf-8'
    let body: string
    try { body = new TextDecoder(set).decode(bytes) } catch { body = new TextDecoder().decode(bytes) }
    return { url: url.href, status: r.status, type, body }
  }
  throw new No(400, 'too many redirects')
}

async function search(query: string, key: string | null): Promise<string> {
  const q = query.trim().slice(0, 400)
  if (q.length < 2) throw new No(400, 'no search words')
  let list: { title: string; url: string; text: string }[] = []
  if (key) {
    const r = await fetch('https://api.tavily.com/search', { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ query: q, max_results: 8 }), signal: AbortSignal.timeout(15_000) }).catch(() => null)
    if (r?.ok) list = (await r.json()).results.map((x: Record<string, string>) => ({ title: x.title, url: x.url, text: x.content }))
  }
  if (!list.length) {
    const p = await get(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`)
    if (p.status !== 200) throw new No(503, 'the search service is busy')
    list = readResults(p.body)
  }
  return list.length ? list.map((x, i) => `${i + 1}. ${x.title} — ${x.url}\n${x.text}\n`).join('\n') : 'No results.'
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS })
  try {
    if (req.method !== 'POST') throw new No(405, 'POST only')
    const what = new URL(req.url).pathname.split('/').at(-1)
    const text = await req.text()
    if (text.length > 8_000_000) throw new No(413, 'too much at once')
    const a = JSON.parse(text)
    const own = req.headers.get('x-iris-key')
    if (what === 'ai' || what === 'image') {
      const provider = what === 'image' ? 'nvidia' : String(a.provider)
      if (!Object.hasOwn(ENDPOINT, provider)) throw new No(400, 'unknown provider')
      let key = own ?? ''
      if (!own) {
        const kin = (await use(req, 'ai')).family ? await family() : undefined
        if (kin?.provider === provider) {
          key = kin.key
          // Theirs is the model the owner chose, whatever they ask for.
          if (what === 'ai') a.body = { ...a.body, model: kin.model }
        } else if (provider === 'nvidia') {
          key = Deno.env.get('IRIS_NVIDIA_KEY') ?? ''
          if (what === 'ai' && !SHARED.test(String(a.body?.model))) throw new No(402, 'no-key')
        }
        if (what === 'ai') {
          const b = a.body
          a.body = { model: b.model, messages: b.messages, tools: b.tools, tool_choice: b.tool_choice, temperature: b.temperature, chat_template_kwargs: b.chat_template_kwargs, reasoning_effort: b.reasoning_effort, stream: true, [b.max_completion_tokens ? 'max_completion_tokens' : 'max_tokens']: Math.min(Number(b.max_completion_tokens ?? b.max_tokens) || 8192, 16384) }
        }
      }
      if (!key) throw new No(402, 'no-key')
      await use(req, what === 'image' ? 'image' : 'own')
      const r = await fetch(what === 'image' ? 'https://ai.api.nvidia.com/v1/genai/black-forest-labs/flux.1-schnell' : ENDPOINT[provider], {
        method: 'POST', redirect: 'error', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify(what === 'image' ? { prompt: String(a.prompt).slice(0, 2000) } : a.body),
        // They pressed Stop: nothing goes on at their cost.
        signal: what === 'image' ? AbortSignal.timeout(60_000) : req.signal,
      })
      if (!r.ok) return json(r.status, { error: (await r.text()).replaceAll(key, '***').slice(0, 600) })
      if (what === 'ai') return new Response(r.body, { headers: { ...CORS, 'content-type': 'text/event-stream', 'cache-control': 'no-store' } })
      const art = (await r.json()).artifacts?.[0]
      if (!art?.base64 || art.finishReason === 'CONTENT_FILTERED') throw new No(422, 'the picture service refused this request')
      return json(200, { text: `data:image/jpeg;base64,${art.base64}` })
    }
    if (what === 'search') { await use(req, 'search'); return json(200, { text: await search(String(a.query ?? ''), req.headers.get('x-iris-search')) }) }
    if (what === 'read') {
      await use(req, 'read')
      const p = await get(String(a.url ?? ''))
      const t = /html/.test(p.type) ? toText(p.body) : { title: '', text: p.body }
      return json(200, { text: `${t.title}\n${p.url} (HTTP ${p.status})\n\n${t.text.slice(0, 14_000)}` })
    }
    throw new No(404, 'unknown')
  } catch (e) {
    return json(e instanceof No ? e.status : 502, { error: e instanceof Error ? e.message : String(e) })
  }
})
