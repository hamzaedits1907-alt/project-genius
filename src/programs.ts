import { COMMITS } from './browser'
import { host, type Inside } from './host'
import { approve, getState, saveSettings } from './store'
import type { Result } from './tools'

/** In a program also these change something for good. */
const CHANGES = /kaydet|evet|tamam|uygula|boşalt|kapat|yükle|kur\b|save|yes|^ok$|apply|empty|close|install|format|reset|overwrite|speichern|^ja$|übernehmen|schließen|installieren/i

type Open = { id: string; at: Inside; may: Set<string>; typed: string[] }
/** Per job: the window it works in and what was agreed to. */
const jobs = new Map<string, Open>()

const show = (p: Inside): Result => ({ text: `${p.title} (${p.exe})\n${p.things.some((t) => t.secret) ? 'THERE ARE PASSWORD FIELDS HERE. Only the person may fill them.\n' : ''}\n${p.text}\n\nThings you can use:\n${p.things.map((t, i) => `${i} ${t.kind} "${t.name}"${t.value ? ` = "${t.value}"` : ''}`).join('\n')}` })

export async function program(a: Record<string, any>, by: string, mayOpen: (name: string) => Promise<string>): Promise<Result> {
  const { settings: s } = getState()
  const no = { text: 'The person said no. Do not try again; carry on without it.' }
  if ((s.rules.programs ?? 'ask') === 'block') return { text: 'The person does not allow you to use programs.' }
  if (a.action === 'list') return { text: (await host.programList()).map((p) => `[${p.id}] ${p.exe}: ${p.title}`).join('\n') || 'No program is open that you may use.' }
  if (a.action === 'open') return { text: await mayOpen(String(a.text ?? '')) }
  const id = String(a.window ?? jobs.get(by)?.id ?? '')
  if (!id) return { text: 'Which window? Call list first and give window.' }
  const old = jobs.get(by)
  const may = old?.may ?? new Set<string>()

  // Before anything is even read: what stands in a program goes to the AI.
  const known = (await host.programList()).find((p) => p.id === id)
  if (!known) return { text: 'That window is gone, or that program is off limits. Call list.' }
  if (!may.has(known.exe) && s.programs?.[known.exe] !== 'allow') {
    const always = () => saveSettings({ programs: { ...getState().settings.programs, [known.exe]: 'allow' } })
    if (!(await approve({ title: `“${known.title.slice(0, 60)}” programını kullanayım mı?`, detail: 'İçinde yazanlar seçtiğin yapay zekâya gider. Kaydetmeden, göndermeden ya da silmeden önce yine sorarım.', yes: 'İzin ver', always: 'Bu programda hep', onAlways: always }, by))) return no
    may.add(known.exe)
  }
  const job: Open = old?.id === id ? { ...old, may } : { id, at: { exe: known.exe, title: known.title, text: '', things: [] }, may, typed: [] }
  const keep = (at: Inside) => { jobs.set(by, { ...job, at }); return show(at) }
  if (a.action === 'read') return keep(await host.programRead(id))

  const nr = Number(a.nr)
  const t = job.at.things[nr]
  if (!t) return { text: 'There is no thing with that number; read the window again.' }
  if (t.secret) return { text: 'Only the person may do that.' }
  const text = String(a.text ?? '')
  if (a.action === 'type') {
    // Writing replaces what stands there.
    if (t.value && !(await approve({ title: `“${t.name || job.at.title}” içindeki yazıyı değiştireyim mi?`, removed: t.value, added: text.slice(0, 3000), yes: 'Değiştir' }, by))) return no
    const r = keep(await host.programDo(id, nr, t.name, 'type', text))
    jobs.get(by)!.typed = [...job.typed, `${t.name}: ${text}`]
    return r
  }
  if (a.action !== 'click') return { text: 'action must be list, open, read, click or type.' }
  if (!t.name || COMMITS.test(t.name) || CHANGES.test(t.name) || (job.typed.length && t.kind === 'button')) {
    if (!(await approve({ title: `“${t.name || 'Bu tuş'}” tuşuna basayım mı?`, detail: job.at.title, code: job.typed.join('\n').slice(0, 3000) || undefined, yes: 'Bas' }, by))) return no
  }
  return keep(await host.programDo(id, nr, t.name, 'click', ''))
}

export const leavePrograms = (by: string) => void jobs.delete(by)
