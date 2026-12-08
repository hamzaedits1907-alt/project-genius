(() => {
  // Runs in Iris's own world inside a page. What is numbered here stays in self.things.
  const PICK = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[contenteditable=""],[contenteditable=true],[role=button],[role=link],[role=checkbox],[role=radio],[role=tab],[role=menuitem],[role=option],[role=combobox],[role=switch],[onclick]'
  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim().slice(0, 90)
  const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 2 && r.height > 2 && e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) }
  const all = (root, out = []) => {
    for (const e of root.querySelectorAll('*')) {
      if (e.matches(PICK)) out.push(e)
      if (e.shadowRoot) all(e.shadowRoot, out)
    }
    return out
  }
  const field = (e) => e.matches('textarea,select,[contenteditable=""],[contenteditable=true]') || (e.tagName === 'INPUT' && !/^(submit|button|image|checkbox|radio|reset|file|color|range)$/.test(e.type))
  const name = (e) => clean(e.getAttribute('aria-label') || [...(e.labels || [])].map((l) => l.innerText).join(' ') || (field(e) ? '' : e.innerText) || e.placeholder || e.title || e.querySelector?.('img[alt]')?.alt || (/^(submit|button)$/.test(e.type) ? e.value : '') || e.name)
  const hints = (e) => `${e.type} ${e.autocomplete} ${e.name} ${e.id} ${e.placeholder} ${e.getAttribute('aria-label') || ''}`
  const SECRET = /password|parola|şifre|passwort|one-time|\botp\b|cc-|card.?n|kart.?n|\bcvv|\bcvc|iban|kimlik|tckn|\bssn\b|passport|\bpin\b/i
  const secret = (e) => e.tagName === 'INPUT' && SECRET.test(hints(e))
  const search = (e) => field(e) && (e.type === 'search' || !!e.closest('[role=search]') || e.getAttribute('role') === 'searchbox' || /(^|\W)(q|query|search\w*|ara\w*|suche\w*|keywords?)(\W|$)/i.test(`${e.name} ${e.id} ${e.placeholder} ${e.getAttribute('aria-label') || ''}`)) && !secret(e) && !e.form?.querySelector('input[type=password]')
  const submits = (e) => { const f = e.form || e.closest('form'); return !!f && (e.type === 'submit' || e.type === 'image') && ![...f.elements].some(search) }
  const kind = (e) => e.getAttribute('role') || (field(e) ? (e.tagName === 'SELECT' ? 'select' : 'field') : e.tagName === 'A' ? 'link' : /checkbox|radio/.test(e.type) ? e.type : 'button')
  const get = (n, called) => {
    const e = self.things?.[n]
    if (!e?.isConnected || !shown(e)) throw new Error('that is no longer on the page; read again')
    if (called != null && name(e) !== called) throw new Error('that has changed; read again')
    return e
  }
  return {
    read(from) {
      self.things = all(document).filter((e) => !e.disabled && shown(e)).slice(0, 220)
      const text = (document.body?.innerText || '').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n')
      return {
        url: location.href, title: document.title, text: text.slice(from, from + 7000), more: Math.max(text.length - from - 7000, 0),
        secret: all(document).some((e) => secret(e) && shown(e)),
        things: self.things.map((e) => ({ kind: kind(e), name: name(e), value: field(e) && !secret(e) ? clean(e.value ?? e.innerText) : e.type === 'checkbox' || e.type === 'radio' ? String(e.checked) : undefined, options: e.tagName === 'SELECT' ? [...e.options].slice(0, 30).map((o) => clean(o.text)) : undefined, secret: secret(e) || undefined, search: search(e) || undefined, submits: submits(e) || undefined, file: e.type === 'file' || undefined, to: e.tagName === 'A' && /^https?:/.test(e.href) ? e.href : undefined })),
      }
    },
    secret: () => all(document).some((e) => secret(e) && shown(e)),
    aim(n, called, typing) {
      const e = get(n, called)
      if (secret(e) || e.type === 'file') throw new Error('only the person may do that')
      if (typing && !field(e)) throw new Error('nothing can be typed there')
      e.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
      const r = e.getClientRects()[0], x = r.x + r.width / 2, y = r.y + r.height / 2
      let hit = document.elementFromPoint(x, y)
      while (hit?.shadowRoot?.elementFromPoint(x, y) && hit.shadowRoot.elementFromPoint(x, y) !== hit) hit = hit.shadowRoot.elementFromPoint(x, y)
      if (hit && hit !== e && !e.contains(hit) && !hit.contains(e) && ![...(e.labels || [])].some((l) => l.contains(hit))) throw new Error(`something lies on top of it: ${clean(hit.innerText) || hit.tagName}`)
      return { x, y }
    },
    clear(n) { const e = get(n); e.focus(); e.select ? e.select() : getSelection().selectAllChildren(e) },
    select(n, called, text) {
      const e = get(n, called), o = [...(e.options || [])].find((o) => clean(o.text).toLowerCase() === text.toLowerCase()) || [...(e.options || [])].find((o) => clean(o.text).toLowerCase().includes(text.toLowerCase()))
      if (!o) throw new Error('there is no such option')
      e.value = o.value
      for (const t of ['input', 'change']) e.dispatchEvent(new Event(t, { bubbles: true }))
    },
    send(n, called, text) {
      const e = get(n, called)
      if (!field(e) || secret(e)) throw new Error('nothing can be sent there')
      // What was agreed to, and nothing else, goes out.
      if ((e.value ?? e.innerText).replace(/\s+/g, ' ').trim() !== text.replace(/\s+/g, ' ').trim()) throw new Error('the text in the field is not the one that was agreed to')
      e.focus()
    },
    search(n) { const e = get(n); if (!search(e)) throw new Error('that is not a search box'); e.focus() },
  }
})()
