import DOMPurify from 'dompurify'
import katex from 'katex'
import { marked } from 'marked'
import { memo, type MouseEvent } from 'react'
import { host } from './host'

// No pictures: a picture address is a way to send data out without a click.
const CLEAN = { FORBID_TAGS: ['img', 'style', 'form', 'input', 'button', 'iframe', 'svg', 'video', 'audio'], FORBID_ATTR: ['style', 'id', 'class'] }

export function toHtml(text: string): string {
  const math: string[] = []
  const keep = (tex: string, displayMode: boolean) => `@@MATH${math.push(katex.renderToString(tex, { displayMode, throwOnError: false })) - 1}@@`
  // Odd pieces are code, which is left alone.
  const src = text
    .split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/)
    .map((s, i) => (i % 2 ? s : s.replace(/\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]/g, (_, a, b) => keep(a ?? b, true)).replace(/\$(?!\s)([^$\n]+?)(?<!\s)\$(?!\d)|\\\((.+?)\\\)/g, (_, a, b) => keep(a ?? b, false))))
    .join('')
  const html = DOMPurify.sanitize(marked.parse(src, { async: false, breaks: true, gfm: true }), CLEAN)
  return html.replace(/@@MATH(\d+)@@/g, (_, i) => math[+i] ?? '')
}

function open(e: MouseEvent) {
  const a = (e.target as Element).closest('a')
  if (!a) return
  e.preventDefault()
  void host.openUrl(a.href).catch(() => {})
}

export const Markdown = memo(({ text }: { text: string }) => <div className="prose" onClick={open} dangerouslySetInnerHTML={{ __html: toHtml(text) }} />)
