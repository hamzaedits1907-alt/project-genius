import DOMPurify from 'dompurify'
import { marked } from 'marked'
import { ask, textOf } from './ai'
import { search, browse } from './browser'
import { program } from './programs'
import { deleteEvent, eventsBetween, problem, saveEvent, type Repeat } from './events'
import { host, onWeb, type Box, type Mark, type Thing } from './host'
import { approve as approveBy, getState, isWork, MAIN, patch, saveJobs, saveMemory, saveTasks, saveWatches, type Ask, type Job, type Watch } from './store'
import { ARTIST, artRequest, readArt } from './visuals/artist'
import { faults } from './visuals/Drawing'
import { evaluate } from './visuals/expression'
import { build, facts, HELP } from './visuals/geometry'
import { visit } from './Friends'
import { addExam, addGoal, dueCards, finishTask, keep, mark, startFocus, stopFocus, today } from './life'
import { forget, recall } from './memory'
import { SCENES } from './visuals/scenes'
import { buildApp } from './visuals/builder'
import { busy, edit, startWork, stopWork, tellWork, workOf } from './work'

const p = (properties: Record<string, unknown>, required = Object.keys(properties)) => ({ type: 'object', properties, required })
const str = (description: string) => ({ type: 'string', description })
const num = { type: 'number' }
const vec = (description: string) => ({ type: 'array', items: num, description })

const list = (items: unknown, description?: string) => ({ type: 'array', items, ...(description ? { description } : {}) })
const pick = (...e: readonly string[]) => ({ type: 'string', enum: e })

const part = p(
  {
    shape: pick('box', 'sphere', 'cylinder', 'cone', 'torus', 'tube', 'capsule', 'dome', 'ellipsoid', 'wedge', 'gear', 'coil', 'lathe', 'extrude', 'pipe'),
    size: vec('box and wedge [w,h,d]; sphere and dome [r]; ellipsoid [rx,ry,rz]; cylinder, cone, capsule [r,h] along y; torus [R,r]; tube [outerR,innerR,h] along y; gear [r,thickness,teeth] along y; coil (spring) [r,h,turns]; extrude [depth]; pipe [r]'),
    points: list({ type: 'array', items: num }, 'lathe (bottles, vases, wheels): outline [[radius,height],...]. extrude: outline [[x,y],...]. pipe (hoses, wires, arms): the way [[x,y,z],...]'),
    position: vec('[x,y,z] of the middle'),
    rotation: vec('degrees [x,y,z]'),
    color: str('hex colour'),
    material: pick('plain', 'metal', 'glass', 'rubber', 'shiny', 'glow'),
    ring: vec('[how many, radius]: copies in a circle around y'),
    row: vec('[how many, dx, dy, dz]: copies in a row'),
    label: str('short name, only for parts worth naming'),
    explode: vec('[x,y,z] offset when pulled apart'),
    spin: vec('turns per second around [x,y,z]'),
    orbit: vec('[radius, turns per second] around position in the xz plane'),
  },
  ['shape', 'position', 'color'],
)

/** What only works on their computer. */
const PC = /^(look_at_screen|draw_on_screen|open|find_files|media|browser|program|search_mail|read_mail|send_mail|list_files|read_file|edit_file|write_file|run_command)$/
/** Where Iris is talking. Fewer tools in each place means fewer wrong ones chosen. `alone`: nobody is there to agree to anything. */
export type Place = 'main' | 'chat' | 'workshop' | 'alone' | 'work'
const ONLY: Partial<Record<Place, RegExp>> = {
  alone: /^(remember|recall|list_events|web_search|read_page|weather|calculate|currency|show_info)$/,
  work: /^(plan|browser|program|save_document|remember|recall|add_task|list_events|add_event|change_event|search_mail|read_mail|send_mail|web_search|read_page|find_files|calculate|currency|weather|show_info|plot|draw|make_image)$/,
  workshop: /^(remember|recall|forget|add_task|look_at_screen|draw_on_screen|web_search|read_page|calculate|show_info|draw|list_files|read_file|edit_file|write_file|run_command)$/,
}

type Tool = { name: string; description: string; parameters: unknown; workshop?: boolean; main?: boolean; work?: boolean }

const TOOLS: Tool[] = [
  { name: 'remember', description: 'Save one lasting fact about the person.', parameters: p({ text: str('One short sentence in their language') }) },
  { name: 'forget', description: 'Delete a remembered fact by its id.', parameters: p({ id: str('id in brackets') }) },
  { name: 'recall', description: 'Search everything the two of you ever said, in all conversations, and your notes.', parameters: p({ words: str('the important words, also other words for the same, e.g. "sınav matematik yazılı not"') }) },
  { name: 'add_task', description: 'Add a task or reminder. With a due time they get a notification.', parameters: p({ title: str('short title'), due: str('local time like 2026-12-08T18:00, only if there is one') }, ['title']) },
  { name: 'finish_task', description: 'Mark a task as done by its id.', parameters: p({ id: str('id in brackets') }) },
  { name: 'look_at_screen', description: 'See a picture of what is on their screen right now.', parameters: p({}) },
  {
    name: 'draw_on_screen',
    description: 'Mark things on their real screen. Call look_at_screen first.',
    parameters: p({ marks: list(p({ target: { ...num, description: 'number of the thing in the list' }, x: num, y: num, style: { ...pick('box', 'arrow', 'underline', 'spotlight'), description: 'spotlight darkens everything else' }, text: str('a few words: what to do here') }, ['text']), 'In the order they should act. Only for a thing that is not in the list give x and y from 0 (left, top) to 1000 instead of target.') }),
  },
  {
    name: 'draw',
    description: 'Draw a picture in the chat: a diagram that explains, or anything they want drawn (a cat, a car). An illustrator who knows nothing of the conversation draws it, so describe it completely.',
    parameters: p({ title: str('short title'), describe: str('What is to be seen: every thing, where it is (left, right, in front of, inside), which is bigger, what moves which way, and the words to write on it. In their language.'), change: { type: 'boolean', description: 'true to change the drawing before this one; then describe only the change' }, ready: { ...pick(...Object.keys(SCENES)), description: 'if it is exactly one of these' } }, ['title', 'describe']),
  },
  { name: 'geometry', description: `Construct an exact geometric figure. ${HELP}`, parameters: p({ title: str('title'), steps: list({ type: 'string' }) }) },
  { name: 'worked_steps', description: 'Solve or derive something on a board, one line at a time.', parameters: p({ title: str('title'), steps: list(p({ say: str('what is done and why, short'), math: str('LaTeX of the result, without $') }, ['say'])) }) },
  {
    name: 'show_info',
    description: 'Show how things belong together as a picture. cycle: what repeats. tree, mindmap: what belongs to what. venn: what overlaps.',
    parameters: p({ kind: pick('cycle', 'tree', 'mindmap', 'venn'), title: str('title'), items: list(p({ title: str('short; for timeline the date'), detail: str('one or two sentences; for compare a short list'), value: { ...num, description: 'the number, for charts and number cards' }, unit: str('unit of value'), parent: str('tree and mindmap: title of the item above it. venn: the circle it lies in, or "A + B" for the overlap; the circles themselves have none.') }, ['title'])) }),
  },
  { name: 'quiz', description: 'Test them with multiple-choice questions, one at a time. What they get wrong is kept by itself and comes back.', parameters: p({ title: str('title'), subject: str('school subject, like Matematik'), questions: list(p({ question: str('question, maths in $'), options: list({ type: 'string' }), answer: { ...num, description: 'index of the right option, from 0' }, why: str('why it is right') })) }) },
  { name: 'flashcards', description: 'Cards to learn by heart: words, terms, dates.', parameters: p({ title: str('title'), subject: str('school subject, like Matematik'), cards: list(p({ front: str('question'), back: str('answer') })) }) },
  { name: 'review', description: 'Go over the kept questions that are due today, as cards in the chat.', parameters: p({}) },
  { name: 'keep_question', description: 'Keep a question they got wrong or did not know (in a photo of their work, for example), so that it comes back until it sits.', parameters: p({ question: str('the question, complete in itself, maths in $'), answer: str('the answer, short'), subject: str('school subject, like Matematik') }) },
  { name: 'plan_exam', description: 'They have an exam: keeps it and spreads the learning over the days until then, as tasks.', parameters: p({ title: str('like Matematik sınavı'), date: str('2026-12-18'), topics: list({ type: 'string' }, 'only the subjects they named themselves, two to six words each; none named: empty') }, ['title', 'date']) },
  { name: 'focus', description: 'Start a countdown on their screen: time to concentrate, or a plain timer. minutes 0 ends it.', parameters: p({ minutes: num, what: str('what for'), timer: { type: 'boolean', description: 'true for a plain timer (food, a break)' } }, ['minutes']) },
  { name: 'add_goal', description: 'A habit they want to keep every day, or a goal to count up to.', parameters: p({ title: str('like Kitap oku'), target: { ...num, description: 'only for a goal: up to how many' } }, ['title']) },
  { name: 'mark_goal', description: 'They did a habit today, or got on with a goal.', parameters: p({ id: str('id in brackets'), by: { ...num, description: 'goal: how many more' } }, ['id']) },
  {
    name: 'plot',
    description: 'Plot functions of x.',
    parameters: p({
      expressions: list({ type: 'string' }, 'e.g. "x^2", "a*sin(x)"'), from: num, to: num,
      params: list(p({ name: str('one letter used in an expression'), min: num, max: num, start: num }), 'sliders, to show what a letter does'),
      area: vec('[from,to]: colour and measure the area under the first curve'),
      tangentAt: { ...num, description: 'x where the first curve gets its tangent' },
      points: list(p({ x: num, y: num, text: str('name') }, ['x', 'y']), 'points worth naming'),
    }, ['expressions', 'from', 'to']),
  },
  {
    name: 'show_3d',
    description: 'Build an interactive 3D model. They can turn it, pull it apart, cut it open and see it as a technical drawing. 10 to 40 parts that touch each other properly, so it is recognisable at a glance. Whole model about 6 units wide, y is up, stands on y = 0. Use metal, glass and rubber where they belong, rings and rows for things that repeat. style is solid unless they ask for a technical drawing.',
    parameters: p({ title: str('title'), style: pick('solid', 'blueprint'), parts: list(part) }, ['title', 'parts']),
  },
  { name: 'list_events', description: 'What is in their calendar between two local times.', parameters: p({ from: str('2026-12-08T00:00'), to: str('2026-12-09T00:00') }) },
  { name: 'add_event', description: 'Put something in their calendar.', parameters: p({ title: str('short title'), start: str('local time like 2026-12-08T18:00'), end: str('local time; one hour later unless they say'), all_day: { type: 'boolean' }, place: str('where'), notes: str('details'), repeat: { type: 'string', enum: ['daily', 'weekly', 'monthly', 'yearly'] } }, ['title', 'start', 'end']) },
  { name: 'change_event', description: 'Change an event. Give its title, start and end as they should be now.', parameters: p({ id: str('id in brackets from list_events'), title: str('title'), start: str('local time'), end: str('local time'), place: str('where'), notes: str('details') }, ['id', 'title', 'start', 'end']) },
  { name: 'delete_event', description: 'Delete an event.', parameters: p({ id: str('id in brackets from list_events'), title: str('its title') }) },
  { name: 'search_mail', description: 'Their newest e-mails, or those that match some words.', parameters: p({ query: str('words to look for; empty for the newest') }) },
  { name: 'read_mail', description: 'Read one e-mail completely.', parameters: p({ folder: str('folder from search_mail'), uid: num }) },
  { name: 'send_mail', description: 'Send an e-mail. The person sees it and has to agree first, so write it completely.', parameters: p({ to: str('address'), subject: str('subject'), text: str('the whole text, in their name'), reply_to: str('message id from read_mail, if this is an answer') }, ['to', 'subject', 'text']) },
  { name: 'web_search', description: 'Search the web.', parameters: p({ query: str('search words') }) },
  { name: 'read_page', description: 'Read a web page as text.', parameters: p({ url: str('https address') }) },
  { name: 'make_image', description: 'Make a picture: a photo or a painting. Not for diagrams or anything with writing in it.', parameters: p({ prompt: str('detailed, in English') }) },
  { name: 'make_app', description: 'Build a working thing into the chat: a website (kind site), a game (kind game) or a small tool (kind app). A builder who knows nothing of the conversation builds it, so describe it completely. Takes one to three minutes.', parameters: p({ kind: pick('app', 'game', 'site'), title: str('short title, in their language'), describe: str('What it is for and what they want to do with it; what can be changed and what that changes; formulas, rules, real values; what is worth keeping. Not the layout, colours or sizes: the builder is a better designer. In their language.'), change: str('to change an app made before: its id in brackets; then describe only the change') }, ['title', 'describe']) },
  { name: 'calculate', description: 'Work out a sum exactly.', parameters: p({ expression: str('like 1499*0.85 or sqrt(2)^3; functions sin cos tan (radians) ln log sqrt exp fact') }) },
  { name: 'weather', description: 'Weather now and for a week.', parameters: p({ place: str('town') }) },
  { name: 'currency', description: 'Convert money with the rate of the European Central Bank.', parameters: p({ amount: num, from: str('TRY'), to: str('EUR') }) },
  { name: 'open', description: 'Open a program, a web page or one of their files.', parameters: p({ kind: pick('program', 'web', 'file'), what: str('name of the program, https address, or the full path from find_files') }) },
  { name: 'find_files', description: 'Find their documents, pictures, music and videos by name.', parameters: p({ words: str('part of the name') }) },
  { name: 'media', description: 'Music and volume.', parameters: p({ action: pick('play_pause', 'next', 'previous', 'volume_up', 'volume_down', 'mute'), times: { ...num, description: 'volume: each time is 2 percent' } }, ['action']) },
  { name: 'copy', description: 'Put text on their clipboard.', parameters: p({ text: str('text') }) },
  { name: 'check_in', description: 'Set an alarm for yourself: at that time you wake up and write to them.', parameters: p({ at: str('local time like 2026-12-08T18:00'), about: str('what to do or ask then, with everything you need to know'), repeat: pick('daily', 'weekdays', 'weekly'), by_them: { type: 'boolean', description: 'true if they asked for it' } }, ['at', 'about']), main: true },
  { name: 'cancel_check_in', description: 'Delete one of your alarms.', parameters: p({ id: str('id in brackets') }), main: true },
  { name: 'start_work', description: 'Start a job that you do in the background, on your own, with the web, your own browser (you can click, type, fill in forms) and documents. For anything that takes more than about three look-ups: research, comparing, finding offers, preparing a document, doing something on a website. Several can run at once. The result comes here by itself.', parameters: p({ title: str('two to five words'), goal: str('The complete task for someone who has not read this conversation: what is wanted, why, all details and wishes you know, what the result should look like. In their language.') }), main: true },
  { name: 'steer_work', description: 'Tell one of your background jobs something new, or have a finished one go on.', parameters: p({ id: str('id in brackets'), text: str('what changes') }), main: true },
  { name: 'stop_work', description: 'Stop one of your background jobs.', parameters: p({ id: str('id in brackets') }), main: true },
  { name: 'visit_friend', description: 'Your little character walks over to a friend of theirs, on that friend\'s computer, with a note, and comes home with the answer. The person sees the note and has to agree first.', parameters: p({ friend: str('name of the friend'), note: str('the note, in their name') }) },
  { name: 'watch', description: 'Keep an eye on something on the web for them and speak up when it happens: a price, a listing, stock, news, a result. If it is about one page, find its exact address with web_search first.', parameters: p({ what: str('what they wait for, in their language'), url: str('the page to look at'), query: str('or, if there is no one page: search words'), hours: { ...num, description: 'how often to look, 0.5 to 168' }, below: { ...num, description: 'speak up once the number is at or under this' }, above: { ...num, description: 'speak up once the number is at or over this' } }, ['what', 'hours']), main: true },
  { name: 'stop_watch', description: 'Stop keeping an eye on something.', parameters: p({ id: str('id in brackets') }), main: true },
  { name: 'plan', description: 'Your plan for this job, which they can see. Call it first, and again each time a step is finished.', parameters: p({ steps: list({ type: 'string' }, 'three to six, two to six words each, in their language'), done: { ...num, description: 'how many of them are finished' } }), work: true },
  {
    name: 'browser',
    description: 'Your own web browser, for what web_search and read_page cannot do: searching inside a site, filters, forms, things that need signing in. Each call gives back the page as text and a numbered list of things. open: url. read: the page again (from: position in the text). click, type, select: nr, text. send: nr, text: writes a message into a chat box and sends it with Enter (the person is asked first). Typing into a search box also searches. scroll: text up or down. back. look: a picture. hand_over: the person signs in, pays or solves a robot check themselves; text says what they should do.',
    parameters: p({ action: pick('open', 'read', 'click', 'type', 'send', 'select', 'scroll', 'back', 'look', 'hand_over'), url: str('https address'), nr: { ...num, description: 'number of the thing' }, text: str('what to type or choose'), from: num }, ['action']),
    work: true,
  },
  {
    name: 'program',
    description: 'Use a program on their Windows computer by its buttons and fields (not browsers, terminals or Windows settings). list: the open windows. open: starts a program, text is its name; then list. read: window, what is in it, as text and a numbered list. click: nr. type: nr, text, replaces what stands in a field. The mouse is not moved. Programs that show nothing here cannot be used; say so.',
    parameters: p({ action: pick('list', 'open', 'read', 'click', 'type'), window: str('id in brackets'), nr: num, text: str('what to type, or the name of the program') }, ['action']),
    work: true,
  },
  { name: 'save_document', description: 'Save something worth keeping in their Documents, in the folder Iris: a report, a plan, a letter (html, which you write as Markdown) or a table (csv).', parameters: p({ name: str('file name without ending'), kind: pick('html', 'csv', 'txt'), content: str('html: Markdown text. csv: rows with ; between the columns') }), work: true },
  { name: 'list_files', description: 'List the files in the Workshop folder.', parameters: p({}), workshop: true },
  { name: 'read_file', description: 'Read a file in the Workshop folder.', parameters: p({ path: str('relative path') }), workshop: true },
  { name: 'edit_file', description: 'Replace one exact piece of text in a file. find must occur exactly once.', parameters: p({ path: str('relative path'), find: str('exact text'), replace: str('new text') }), workshop: true },
  { name: 'write_file', description: 'Create a file or replace it completely.', parameters: p({ path: str('relative path'), content: str('whole content') }), workshop: true },
  { name: 'run_command', description: 'Run a PowerShell command in the Workshop folder. 3 minutes at most, no interaction, no servers that keep running.', parameters: p({ command: str('command') }), workshop: true },
]

export const toolSpecs = (place: Place, workspace: string | null) =>
  TOOLS.filter((t) => (t.workshop ? place === 'workshop' && workspace : t.main ? place === 'main' : t.work ? place === 'work' : true) && (ONLY[place]?.test(t.name) ?? true) && !(onWeb && PC.test(t.name)) && (t.name !== 'visit_friend' || !!getState().meet?.friends.length)).map(({ name, description, parameters }) => ({ type: 'function', function: { name, description, parameters } }))

const DENIED = 'The person said no. Do not try again; carry on without it or ask what they prefer.'
const newId = () => crypto.randomUUID().slice(0, 6)

/** They pressed the button that means it: no need to ask once more. */
let lookUntil = 0
export const mayLookNow = () => { lookUntil = Date.now() + 60_000 }

async function mayLook(approve: (a: Ask) => Promise<boolean>) {
  const { screen } = getState().settings
  if (screen !== 'ask') return screen === 'always'
  if (Date.now() < lookUntil) return true
  return approve({ title: 'Ekranına bakayım mı?', detail: 'Ekranının bir görüntüsü, seçtiğin yapay zekâ sağlayıcısına gönderilecek.', yes: 'Bak' })
}

const MAY_READ = { title: 'E-postalarına bakayım mı?', detail: 'Baktığım e-postalar, cevap için seçtiğin yapay zekâ sağlayıcısına gönderilecek.', yes: 'Bak', allow: 'mailAllowed' as const }

// Other people write e-mails and invitations. After one was read in a chat, a trick in it could make
// Iris carry private things to the web inside an address, so the person is asked first.
const FROM_OTHERS = () => new Set(['search_mail', 'read_mail', ...(getState().settings.calendar === 'google' ? ['list_events'] : [])])
export const hasRead = (chat: string) => [chat, ...(isWork(chat) ? [MAIN] : [])].some((id) => getState().messages[id]?.some((m) => (m.wake && textOf(m).includes('You looked around')) || m.tool_calls?.some((c) => FROM_OTHERS().has(c.function.name))))
export async function mayGoOut(requestId: string, what: string, alone = false): Promise<boolean> {
  const s = getState()
  const chat = Object.keys(s.running).find((c) => s.running[c] === requestId)
  // The endless conversation writes the task of a job, so what it read counts there too.
  const read = chat && hasRead(chat)
  return !read || (!alone && approveBy({ title: 'İnternete bunu göndereyim mi?', detail: 'Bu konuşmada e-postalarına ya da takvimine baktım.', code: what, yes: 'Gönder' }, chat))
}

/** A page to read and print, without anything in it that could run or call home. */
export function toPage(title: string, md: string): string {
  const body = DOMPurify.sanitize(marked.parse(md, { async: false, gfm: true }), { FORBID_TAGS: ['img', 'style', 'form', 'input', 'button', 'iframe', 'svg', 'video', 'audio'], FORBID_ATTR: ['style', 'id', 'class'] })
  const t = title.replace(/[<>&"]/g, '')
  return `<!doctype html><html lang="tr"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${t}</title><style>body{font:17px/1.65 'Segoe UI',sans-serif;max-width:44rem;margin:4rem auto;padding:0 1.5rem;color:#1b1a18}h1,h2,h3{line-height:1.2;margin:2em 0 .5em}h1{font-size:2.4rem;margin-top:0}a{color:#c23a12}table{border-collapse:collapse;width:100%;margin:1.5em 0}td,th{text-align:left;padding:.55em .8em .55em 0;border-bottom:1px solid #ddd;vertical-align:top}@media print{body{margin:0 auto}}</style><body>${/<h1/.test(body) ? '' : `<h1>${t}</h1>`}${body}</body></html>`
}

export type Result = { text: string; image?: string }
// What a model sends is unchecked JSON; each tool checks what it needs.
type Args = Record<string, any>

/** What was on the screen at the last look, by number. */
let seen: Thing[] = []

const json = async (url: string) => { const t = await host.webRead(url); return JSON.parse(t.slice(t.indexOf('\n\n'))) }

const SKY: [number, string][] = [[0, 'clear'], [2, 'some clouds'], [3, 'overcast'], [48, 'fog'], [57, 'drizzle'], [67, 'rain'], [77, 'snow'], [82, 'showers'], [86, 'snow showers'], [99, 'thunderstorm']]
const sky = (code: number) => SKY.find(([c]) => code <= c)?.[1] ?? ''

async function weather(place: string): Promise<string> {
  const found = (await json(`https://geocoding-api.open-meteo.com/v1/search?count=1&language=tr&name=${encodeURIComponent(place)}`)).results?.[0]
  if (!found) return 'No such place.'
  const w = await json(`https://api.open-meteo.com/v1/forecast?latitude=${found.latitude}&longitude=${found.longitude}&timezone=auto&forecast_days=7&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max`)
  const d = w.daily
  return `${found.name}, ${found.country}. Now ${w.current.temperature_2m}° (feels ${w.current.apparent_temperature}°), ${sky(w.current.weather_code)}, wind ${w.current.wind_speed_10m} km/h.\n` + d.time.map((t: string, i: number) => `${t}: ${d.temperature_2m_min[i]}° to ${d.temperature_2m_max[i]}°, ${sky(d.weather_code[i])}, rain ${d.precipitation_probability_max[i]}%`).join('\n')
}

async function drawing(requestId: string, what: string, before?: string): Promise<string> {
  const { provider, model } = getState().settings
  const messages = [{ role: 'user' as const, content: artRequest(what, 'the language of that description', before) }]
  let wrong = ''
  // A second try is worth it, a third never was.
  for (let i = 0; i < 2; i++) {
    const said = textOf(await ask({ id: requestId, provider, model, quick: true, system: ARTIST, messages: wrong ? [{ ...messages[0], content: `${messages[0].content}\n\nA first try failed: ${wrong} Do better.` }] : messages, tools: [], onUpdate: () => {} }))
    try {
      wrong = faults(readArt(said))
      if (!wrong || i) return said.match(/<svg[\s\S]*/i)![0].slice(0, 28_000)
    } catch (e) {
      wrong = String((e as Error).message)
    }
  }
  throw new Error(`the drawing did not work (${wrong})`)
}

/** Search results; for a job also what stands on the first pages, which saves it a round each. */
async function found(query: string, read: boolean): Promise<string> {
  const text = await search(query)
  if (!read) return text
  const seen = new Set<string>()
  const urls = (text.match(/https?:\/\/[^\s)>\]]+/g) ?? []).filter((u) => { const h = u.split('/')[2]; return !seen.has(h) && seen.add(h) }).slice(0, 3)
  const pages = await Promise.all(urls.map((u) => Promise.race([host.webRead(u), new Promise<string>((r) => setTimeout(r, 7000, ''))]).catch(() => '')))
  return `${text}\n\nWHAT STANDS THERE\n${pages.filter((t) => t.length > 500 && !/\(HTTP [45]\d\d\)/.test(t.slice(0, 600))).map((t) => t.slice(0, 3000)).join('\n---\n')}`
}

export async function runTool(requestId: string, name: string, a: Args, chatId = '', alone = false): Promise<Result> {
  if (alone && !ONLY.alone!.test(name)) return { text: 'Not possible while they are away.' }
  const say = (text: string): Result => ({ text })
  const s = getState()
  const approve = (a: Ask) => approveBy(a, chatId)
  const { rules } = s.settings
  const NEVER = say('The person has forbidden this in the settings.')
  if (TOOLS.find((t) => t.name === name)?.work && !isWork(chatId)) return say(`There is no tool called ${name} here.`)
  if (TOOLS.find((t) => t.name === name)?.workshop && !s.workspace) return say('No folder is open in the Workshop.')
  switch (name) {
    case 'remember': {
      const text = String(a.text ?? '').trim()
      if (!text) return say('Nothing to save.')
      if (!s.memory.some((m) => m.text === text)) saveMemory([...s.memory, { id: newId(), text, at: Date.now() }])
      return say('Saved.')
    }
    case 'forget':
      return say(forget(String(a.id)) ? 'Forgotten.' : 'No such id.')
    case 'recall':
      return say(await recall(String(a.words ?? '')))
    case 'add_task': {
      const due = a.due ? new Date(a.due) : null
      if (due && isNaN(+due)) return say('That date could not be read. Use 2026-12-08T18:00.')
      const task = { id: newId(), title: String(a.title ?? '').trim() || 'Görev', due: due?.toISOString() }
      saveTasks([...s.tasks, task])
      return say(`Added [${task.id}]${due ? ` for ${due.toLocaleString('tr-TR')}. They are notified if Iris is open then.` : '.'}`)
    }
    case 'finish_task':
      if (!s.tasks.some((t) => t.id === a.id)) return say('No such id.')
      finishTask(String(a.id))
      return say('Done.')
    case 'look_at_screen': {
      if (!(await mayLook(approve))) return say(DENIED)
      const got = await host.look()
      seen = got.things
      return { text: `The picture follows. Things in it (number kind "name" at x,y of 1000):\n${seen.map((t, i) => `${i} ${t.kind} "${t.name}" ${Math.round((t.at[0] + t.at[2]) / 2)},${Math.round((t.at[1] + t.at[3]) / 2)}`).join('\n')}`, image: got.image }
    }
    case 'draw_on_screen': {
      const marks = (Array.isArray(a.marks) ? a.marks : []).slice(0, 6).flatMap((m: Args): Mark[] => {
        const [x, y] = [Number(m?.x), Number(m?.y)]
        const at = (m?.target != null && seen[Number(m.target)]?.at) || (m?.x != null && m.y != null && Number.isFinite(x + y) ? ([x - 14, y - 22, x + 14, y + 22] as Box) : null)
        return at ? [{ at, style: ['arrow', 'underline', 'spotlight'].includes(m.style) ? m.style : 'box', text: m.text ? String(m.text).slice(0, 120) : undefined }] : []
      })
      if (!marks.length) return say('Nothing to mark: give target numbers from the last look_at_screen.')
      if (marks.length > 1) marks.forEach((m: Mark, i: number) => (m.nr = i + 1))
      await host.draw({ marks })
      return say(`Marked ${marks.length} on the screen. The marks go away on their own, or with Ctrl+Shift+X.`)
    }
    case 'draw': {
      // Models overlook what is ready, so the title is looked at too.
      const ready = a.ready && Object.hasOwn(SCENES, a.ready) ? SCENES[a.ready] : Object.values(SCENES).find((x) => String(a.title ?? '').toLocaleLowerCase('tr').includes(x.title.toLocaleLowerCase('tr')))
      if (ready && !a.change) return say(`Shown in the chat.\n${ready.svg}`)
      const last = a.change ? s.messages[chatId]?.findLast((m) => m.role === 'tool' && textOf(m).includes('<svg')) : undefined
      return say(`Shown in the chat.\n${await drawing(requestId, String(a.describe || a.title || ''), last && textOf(last).slice(textOf(last).indexOf('<svg')))}`)
    }
    case 'geometry': {
      if (!Array.isArray(a.steps)) return say('Failed: steps must be a list.')
      return say(`Shown in the chat. Exact values: ${facts(build(a.steps.map(String)))}`)
    }
    case 'worked_steps': case 'show_info': case 'quiz': case 'flashcards': case 'plot': case 'show_3d': case 'simulate': {
      // The chat draws it from the arguments, so they have to be there.
      const need = { worked_steps: 'steps', show_info: 'items', quiz: 'questions', flashcards: 'cards', plot: 'expressions', show_3d: 'parts' }[name as string]
      return say(need && !(Array.isArray(a[need]) && a[need].length) ? `Failed: ${need} must be a list with something in it.` : 'Shown in the chat.')
    }
    case 'review': {
      const n = dueCards(s.life).length
      return say(n ? `Shown in the chat: ${n} cards.` : 'There is nothing due today.')
    }
    case 'keep_question':
      keep(String(a.question ?? ''), String(a.answer ?? ''), String(a.subject ?? ''))
      return say('Kept. It comes back by itself.')
    case 'plan_exam': {
      const date = String(a.date ?? '').slice(0, 10)
      if (!/^\d{4}-\d\d-\d\d$/.test(date) || isNaN(Date.parse(date))) return say('That date could not be read. Use 2026-12-18.')
      const n = addExam(String(a.title ?? 'Sınav'), date, Array.isArray(a.topics) ? a.topics.map(String).slice(0, 12) : [])
      return say(n ? `Kept, and ${n} study tasks added to their plan (each at 17:00), the last one the day before.` : 'Kept. There is no day left to plan.')
    }
    case 'focus':
      if (!(Number(a.minutes) > 0)) { stopFocus(); return say('Ended.') }
      startFocus(Number(a.minutes), String(a.what ?? ''), !!a.timer)
      return say(`Started: ${a.minutes} minutes. They see it at the top of their screen and are told when it is over.`)
    case 'add_goal':
      addGoal(String(a.title ?? '').trim() || 'Hedef', Number(a.target) > 0 ? Number(a.target) : undefined)
      return say('Added. They see it under Sen.')
    case 'mark_goal': {
      const g = s.life.goals.find((x) => x.id === a.id)
      if (!g) return say('No such id.')
      // Already marked today: marking again would undo it.
      if (g.target || !g.marks.includes(today())) mark(g.id, Number(a.by) || 1)
      return say('Marked.')
    }
    case 'make_image': {
      const id = `image-${crypto.randomUUID()}`
      if (!(await mayGoOut(requestId, String(a.prompt)))) return say(DENIED)
      try { await host.save(id, await host.makeImage(String(a.prompt ?? ''))) } catch (e) {
        const why = String(e instanceof Error ? e.message : e)
        if (/cancel|refused/.test(why)) throw e
        return say(`Failed: the picture service is not there (${why}). Use draw instead.`)
      }
      return say(`Shown in the chat. [${id}]`)
    }
    case 'make_app': {
      const old = /^app-[\w-]+$/.test(String(a.change ?? '')) ? ((await host.load(a.change)) ?? undefined) : undefined
      const id = await buildApp(requestId, `${a.title}\n${a.describe}`, old, ['game', 'site'].includes(a.kind) ? a.kind : 'app', await mayGoOut(requestId, String(a.title), true))
      // What they had put into it stays.
      const kept = old && (await host.load(`state-${a.change}`))
      if (kept) await host.save(`state-${id}`, kept)
      return say(`Shown in the chat. [${id}] They can use it now. Do not describe it; one short sentence at most.`)
    }
    case 'calculate': {
      const n = evaluate(String(a.expression ?? ''))(NaN)
      return say(Number.isFinite(n) ? `${a.expression} = ${Number(n.toPrecision(14))}` : 'That has no value.')
    }
    case 'weather':
      return say(await weather(String(a.place ?? '')))
    case 'currency': {
      const [from, to] = [String(a.from), String(a.to)].map((c) => c.toUpperCase().replace('TL', 'TRY').replace(/[^A-Z]/g, '').slice(0, 3))
      const r = await json(`https://api.frankfurter.dev/v1/latest?base=${from}&symbols=${to}`)
      const rate = r.rates?.[to]
      return say(rate ? `${a.amount} ${from} = ${Number((Number(a.amount) * rate).toPrecision(8))} ${to} (rate of ${r.date})` : 'No rate for that.')
    }
    case 'open': {
      const what = String(a.what ?? '')
      if (a.kind === 'program') return say(`Opened ${await host.openApp(what)}.`)
      if (a.kind === 'file') return host.openFile(what).then(() => say('Opened.'))
      if (!(await mayGoOut(requestId, what))) return say(DENIED)
      await host.openUrl(/^https?:\/\//.test(what) ? what : `https://${what}`)
      return say('Opened.')
    }
    case 'find_files':
      return say((await host.findFiles(String(a.words ?? ''))).join('\n') || 'Nothing found on the desktop, in documents, downloads, pictures, music or videos.')
    case 'media':
      await host.mediaKey(String(a.action), Math.min(Math.max(Number(a.times) || 1, 1), 50))
      return say('Done.')
    case 'copy':
      await navigator.clipboard.writeText(String(a.text ?? ''))
      return say('Copied.')
    case 'check_in': {
      const at = String(a.at ?? '').slice(0, 16)
      if (isNaN(Date.parse(at)) || new Date(at) <= new Date()) return say('Give a time in the future like 2026-12-08T18:00.')
      if (s.jobs.length >= 30) return say('There are too many alarms already.')
      const own = !a.by_them
      const job: Job = { id: newId(), at, about: String(a.about ?? ''), own: own || undefined, repeat: !own && ['daily', 'weekdays', 'weekly'].includes(a.repeat) ? a.repeat : undefined }
      saveJobs([...s.jobs, job])
      return say(`Set [${job.id}]: ${new Date(at).toLocaleString('tr-TR')}${job.repeat ? `, ${job.repeat}` : ''}.`)
    }
    case 'cancel_check_in':
      if (!s.jobs.some((j) => j.id === a.id)) return say('No such id.')
      saveJobs(s.jobs.filter((j) => j.id !== a.id))
      return say('Deleted.')
    case 'list_events': {
      if (isNaN(Date.parse(a.from)) || isNaN(Date.parse(a.to))) return say('Use times like 2026-12-08T00:00.')
      const found = await eventsBetween(String(a.from), String(a.to))
      return say(found.map((e) => `[${e.task ? `task ${e.id}` : e.seriesId}] ${e.start} to ${e.end}${e.allDay ? ' (all day)' : ''}: ${e.title}${e.place ? `, at ${e.place}` : ''}`).join('\n') || 'Nothing.')
    }
    case 'add_event': {
      if (rules.calendar === 'block') return NEVER
      let [start, end] = [String(a.start ?? '').slice(0, 16), String(a.end ?? '').slice(0, 16)]
      if (a.all_day) {
        const last = start.slice(0, 10)
        start = `${last}T00:00`
        end = end.slice(0, 10) > last ? `${end.slice(0, 10)}T00:00` : `${new Date(Date.parse(`${last}T00:00Z`) + 86_400_000).toISOString().slice(0, 10)}T00:00`
      }
      const e = { title: String(a.title ?? ''), start, end, allDay: !!a.all_day || undefined, place: a.place, notes: a.notes, repeat: a.repeat as Repeat | undefined }
      const wrong = problem(e)
      if (!wrong && rules.calendar === 'ask' && !(await approve({ title: 'Takvime koyayım mı?', detail: `${e.title}, ${start.replace('T', ' ')}`, yes: 'Koy' }))) return say(DENIED)
      if (wrong) return say(`Not added: ${wrong} Use times like 2026-12-08T18:00.`)
      await saveEvent(e)
      return say(`Added to their ${s.settings.calendar === 'google' ? 'Google' : 'Iris'} calendar: ${new Date(start).toLocaleDateString('tr-TR', { weekday: 'long' })} ${start} to ${end}.`)
    }
    case 'change_event': {
      if (rules.calendar === 'block') return NEVER
      if (rules.calendar === 'ask' && !(await approve({ title: 'Etkinliği değiştireyim mi?', detail: `${a.title}, ${String(a.start).replace('T', ' ')}`, yes: 'Değiştir' }))) return say(DENIED)
      const id = String(a.id ?? '')
      const old = s.events.find((e) => e.id === id)
      if (s.settings.calendar === 'iris' && !old) return say('No such id.')
      await saveEvent({ ...old, id, title: String(a.title ?? ''), start: String(a.start).slice(0, 16), end: String(a.end).slice(0, 16), place: a.place ?? old?.place, notes: a.notes ?? old?.notes })
      return say('Changed.')
    }
    case 'delete_event': {
      if (rules.calendar === 'block') return NEVER
      const id = String(a.id ?? '')
      const old = s.events.find((e) => e.id === id)
      if (s.settings.calendar === 'iris' && !old) return say('No such id.')
      if (!(await approve({ title: 'Bu etkinliği sileyim mi?', detail: `${old?.title ?? a.title ?? ''}${old?.repeat ? ' (tüm tekrarları)' : ''}`, yes: 'Sil' }))) return say(DENIED)
      await deleteEvent(id)
      return say('Deleted.')
    }
    case 'search_mail': {
      const account = s.settings.mail
      if (!(await host.mailAccount(account))) return say('No mail account is connected. They can connect one under Posta.')
      if (!(await approve(MAY_READ))) return say(DENIED)
      const query = String(a.query ?? '').trim()
      // Gmail's archive holds everything, so searching looks there.
      const folder = (query && account === 'google' && (await host.mailFolders(account)).find((f) => f.role === 'archive')?.id) || 'INBOX'
      const { total, items } = await host.mailList(account, folder, query, 0)
      return say(`${total} in all. Folder: ${folder}\n` + items.slice(0, 20).map((m) => `uid ${m.uid}${m.seen ? '' : ' (unread)'} | ${new Date(m.date).toLocaleString('tr-TR')} | ${m.from?.name} <${m.from?.email}> | ${m.subject} | ${m.preview.slice(0, 120)}`).join('\n'))
    }
    case 'read_mail': {
      if (!(await approve(MAY_READ))) return say(DENIED)
      const m = await host.mailRead(s.settings.mail, String(a.folder || 'INBOX'), Number(a.uid))
      return say(`From: ${m.from?.name} <${m.from?.email}>\nTo: ${m.to.map((x) => x.email).join(', ')}\nDate: ${new Date(m.date).toLocaleString('tr-TR')}\nMessage id: ${m.messageId}\nSubject: ${m.subject}\nAttachments: ${m.files.map((f) => f.name).join(', ') || 'none'}\n\n${m.text.slice(0, 12_000)}`)
    }
    case 'visit_friend': {
      const low = (t: string) => t.toLocaleLowerCase('tr').trim()
      const all = s.meet?.friends ?? []
      const fit = (f: (n: string) => boolean) => { const l = all.filter((x) => f(low(x.name))); return l.length === 1 ? l[0] : undefined }
      const want = low(String(a.friend ?? ''))
      const to = fit((n) => n === want) ?? (want && fit((n) => n.includes(want) || want.includes(n)))
      if (!to) return say(all.length ? `Which friend is not clear. Friends: ${JSON.stringify(all.map((x) => x.name))}` : 'They have no friends in Iris yet. They add one by code on the page "Sen".')
      const note = String(a.note ?? '').trim().slice(0, 300)
      if (!(await approve({ title: `${to.name} için misafirliğe gideyim mi?`, code: note || '(not yok)', yes: 'Git' }))) return say(DENIED)
      const bad = await visit(to.id, note)
      return say(bad ? `Did not go: ${bad}` : 'On the way. The answer appears on the screen when it is home again; you will not see it.')
    }
    case 'send_mail': {
      if (rules.mail === 'block') return NEVER
      const account = s.settings.mail
      if (!(await host.mailAccount(account))) return say('No mail account is connected. They can connect one under Posta.')
      const draft = { to: String(a.to ?? ''), cc: '', subject: String(a.subject ?? ''), text: String(a.text ?? ''), inReplyTo: a.reply_to ? String(a.reply_to) : undefined }
      if (!(await approve({ title: 'Bu e-postayı göndereyim mi?', code: `Kime: ${draft.to}\nKonu: ${draft.subject}\n\n${draft.text}`, yes: 'Gönder' }))) return say(DENIED)
      await host.mailSend(account, s.settings.name, draft)
      return say('Sent.')
    }
    case 'web_search':
      return (await mayGoOut(requestId, String(a.query), alone)) ? say(await found(String(a.query), isWork(chatId))) : say(DENIED)
    case 'read_page':
      return (await mayGoOut(requestId, String(a.url), alone)) ? say(await host.webRead(String(a.url))) : say(DENIED)
    case 'start_work': {
      const goal = String(a.goal ?? '').trim()
      if (!goal) return say('Failed: goal is missing.')
      if (s.works.filter(busy).length >= 10) return say('There are ten jobs already. Stop one first.')
      const w = startWork(String(a.title || goal), goal)
      return say(`Started [${w.id}]${s.settings.proactive ? '' : ' (but Iris is paused, so it waits)'}. The result comes here by itself. Tell them in half a sentence that you are on it; you have found out nothing yet.`)
    }
    case 'steer_work':
      if (!workOf(String(a.id))) return say('No such id.')
      tellWork(String(a.id), String(a.text ?? ''))
      return say('Told.')
    case 'stop_work':
      if (!workOf(String(a.id))) return say('No such id.')
      stopWork(String(a.id))
      return say('Stopped.')
    case 'watch': {
      const url = a.url ? (/^https?:/.test(a.url) ? String(a.url) : `https://${a.url}`) : undefined
      if (!url && !a.query) return say('Failed: give url or query.')
      if (s.watches.length >= 20) return say('Twenty things are watched already. Stop one first.')
      if (!(await mayGoOut(requestId, url ?? String(a.query)))) return say(DENIED)
      const n = (v: unknown) => (v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined)
      const w: Watch = { id: newId(), what: String(a.what ?? ''), url, query: url ? undefined : String(a.query), every: Math.min(Math.max((Number(a.hours) || 6) * 60, 30), 10_080), below: n(a.below), above: n(a.above), next: Date.now(), seen: [], at: Date.now() }
      saveWatches([...getState().watches, w])
      return say(`Watching [${w.id}], every ${w.every} minutes while the computer is on.`)
    }
    case 'stop_watch':
      if (!s.watches.some((w) => w.id === a.id)) return say('No such id.')
      saveWatches(s.watches.filter((w) => w.id !== a.id))
      return say('Stopped.')
    case 'plan': {
      const steps = (Array.isArray(a.steps) ? a.steps : []).map((x: unknown) => String(x).slice(0, 80)).slice(0, 8)
      if (!steps.length) return say('Failed: steps must be a list.')
      edit(chatId, { plan: steps, done: Math.min(Math.max(Number(a.done) || 0, 0), steps.length) })
      return say('Noted.')
    }
    case 'browser':
      return browse(a, chatId, (what) => mayGoOut(requestId, what))
    case 'program':
      return program(a, chatId, async (name) => ((await approve({ title: `${name} programını açayım mı?`, yes: 'Aç' })) ? `Opened ${await host.openApp(name)}.` : DENIED))
    case 'save_document': {
      if (rules.documents === 'block') return NEVER
      const [title, kind, content] = [String(a.name || 'Belge'), String(a.kind), String(a.content ?? '')]
      if (rules.documents === 'ask' && !(await approve({ title: `“${title}” belgesini kaydedeyim mi?`, code: content.slice(0, 3000), yes: 'Kaydet' }))) return say(DENIED)
      return say(`Saved: ${await host.saveDocument(title, kind, kind === 'html' ? toPage(title, content) : content)}`)
    }
    case 'list_files':
      return say((await host.wsList()).join('\n') || 'The folder is empty.')
    case 'read_file':
      return say(await host.wsRead(String(a.path)))
    case 'edit_file': {
      const [find, replace] = [String(a.find ?? ''), String(a.replace ?? '')]
      const parts = find ? (await host.wsRead(a.path)).split(find) : []
      if (parts.length !== 2) return say(`find occurs ${Math.max(parts.length - 1, 0)} times; it must occur exactly once. Nothing was changed.`)
      if (!(await approve({ title: a.path, removed: find, added: replace, yes: 'Değiştir', allow: 'filesAllowed' }))) return say(DENIED)
      await host.wsWrite(a.path, parts.join(replace))
      patch({ wsVersion: getState().wsVersion + 1 })
      return say('Changed.')
    }
    case 'write_file': {
      const content = String(a.content ?? '')
      const old = await host.wsRead(a.path).catch(() => undefined)
      if (!(await approve({ title: a.path, removed: old, added: content, yes: old == null ? 'Oluştur' : 'Üzerine yaz', allow: 'filesAllowed' }))) return say(DENIED)
      await host.wsWrite(a.path, content)
      patch({ wsVersion: getState().wsVersion + 1 })
      return say('Written.')
    }
    case 'run_command': {
      const command = String(a.command ?? '')
      if (!(await approve({ title: 'Bu komutu çalıştırayım mı?', code: command, yes: 'Çalıştır' }))) return say(DENIED)
      try {
        return say(await host.wsRun(requestId, command))
      } finally {
        patch({ wsVersion: getState().wsVersion + 1 })
      }
    }
    default:
      return say(`There is no tool called ${name}.`)
  }
}
