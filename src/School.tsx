import { FileUp, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { send } from './agent'
import { cut } from './cut'
import { deeds, PICKABLE, readGiven, type Given } from './files'
import { addExam, answered, daysTo, dueCards, NO_DAY, removeExam, saveLife, startFocus, stopFocus, subjects, today } from './life'
import { Markdown } from './Markdown'
import { MAIN, openChat, patch, useIris } from './store'

/** Goes over the cards that are due, one after the other. What was not known comes again at the end. */
export function Review() {
  const life = useIris((s) => s.life)
  const [queue, setQueue] = useState(() => dueCards(life).slice(0, 30))
  const [all] = useState(queue.length)
  const [back, setBack] = useState(false)
  const [knew, setKnew] = useState(0)
  const missed = useRef(new Set<string>())
  const c = queue[0]
  if (!all) return <p className="none">Bugün tekrar edecek bir şey yok.</p>
  if (!c) return <figure className="visual quiz"><div><p className="score">Bitti</p><p>{all} kartın {knew} tanesini ilk seferde bildin.</p></div></figure>
  const go = (yes: boolean) => {
    answered(c.id, yes)
    if (yes && !missed.current.has(c.id)) setKnew(knew + 1)
    if (!yes) missed.current.add(c.id)
    setQueue(yes ? queue.slice(1) : [...queue.slice(1), c])
    setBack(false)
  }
  return (
    <figure className="visual quiz">
      <figcaption><span>{c.subject}</span><small>{queue.length} kaldı</small></figcaption>
      <div>
        <button className={back ? 'flash back' : 'flash'} onClick={() => setBack(!back)} aria-label="Kartı çevir"><Markdown text={back ? c.back : c.front} /></button>
        {back ? <div className="row"><button className="primary" autoFocus onClick={() => go(true)}>Bildim</button><button onClick={() => go(false)}>Bilemedim</button></div> : <button onClick={() => setBack(true)}>Cevabı göster</button>}
      </div>
    </figure>
  )
}

function Drop() {
  const [given, setGiven] = useState<Given | null>(null)
  const [note, setNote] = useState('')
  const [over, setOver] = useState(false)
  const pick = useRef<HTMLInputElement>(null)
  const take = async (f?: File) => {
    setOver(false)
    if (!f) return
    setNote('Okuyorum')
    try { setGiven(await readGiven(f)); setNote('') } catch (e) { setGiven(null); setNote((e as Error).message) }
  }
  const go = (say: string) => cut(async () => { await openChat(MAIN); void send(MAIN, say, given!.images, { files: given!.text ? [{ name: given!.name, text: given!.text }] : undefined }) })
  return (
    <div className={over ? 'dropzone over' : 'dropzone'} onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); void take(e.dataTransfer.files[0]) }}>
      <input ref={pick} type="file" accept={PICKABLE} hidden onChange={(e) => { void take(e.target.files?.[0]); e.target.value = '' }} />
      {given ? <><strong>{given.name}</strong><div className="row">{deeds(given).map(([n, say], i) => <button key={n} className={i ? '' : 'primary'} onClick={() => go(say)}>{n}</button>)}<button className="quiet" onClick={() => setGiven(null)}>Vazgeç</button></div></> : <button className="quiet" onClick={() => pick.current!.click()}><FileUp size={22} /><span>{note || 'Soru fotoğrafı, PDF ya da not bırak'}</span></button>}
    </div>
  )
}

export function SchoolPage() {
  const life = useIris((s) => s.life)
  const tasks = useIris((s) => s.tasks)
  const focus = useIris((s) => s.focus)
  const review = useIris((s) => s.review)
  const [title, setTitle] = useState('')
  const [date, setDate] = useState('')
  const [topics, setTopics] = useState('')
  const due = dueCards(life).length
  const d = { ...NO_DAY, ...life.days[today()] }
  const exams = life.exams.filter((e) => daysTo(e.date) >= 0)
  if (review) return <section className="page"><h1>Tekrar</h1><Review /><button className="quiet" onClick={() => patch({ review: false })}>Okula dön</button></section>
  return (
    <section className="page">
      <h1>Okul</h1>
      <Drop />
      <div className="stats">
        <div><b>{due}</b><span>kart tekrar bekliyor</span>{due > 0 && <button className="primary" onClick={() => cut(() => patch({ review: true }))}>Tekrara başla</button>}</div>
        <div><b>{d.focus}</b><span>dakika odaklandın bugün</span>{focus ? <button onClick={stopFocus}>Odağı bitir</button> : <button onClick={() => startFocus(25)}>25 dakika odaklan</button>}</div>
        <div><b>{d.right}</b><span>doğru, {d.wrong} yanlış bugün</span></div>
      </div>
      <h2>Sınavlar</h2>
      <form className="add exam-add" onSubmit={(e) => { e.preventDefault(); if (!title.trim() || !date) return; addExam(title.trim(), date, topics.split(',').map((t) => t.trim()).filter(Boolean)); setTitle(''); setDate(''); setTopics('') }}>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Sınav" aria-label="Sınav" />
        <input type="date" min={today()} value={date} onChange={(e) => setDate(e.target.value)} aria-label="Sınav tarihi" />
        <input value={topics} onChange={(e) => setTopics(e.target.value)} placeholder="Konular, virgülle" aria-label="Konular" />
        <button className="primary">Planla</button>
      </form>
      <ul className="rows">
        {exams.map((e) => {
          const mine = tasks.filter((t) => t.exam === e.id)
          const done = mine.filter((t) => t.done).length
          const n = daysTo(e.date)
          return <li key={e.id}><span>{e.title}<small>{n === 0 ? 'Bugün' : n === 1 ? 'Yarın' : `${n} gün kaldı`}{mine.length > 0 && `, planın ${done}/${mine.length} adımı bitti`}</small>{mine.length > 0 && <i className="meter"><i style={{ scale: `${done / mine.length} 1` }} /></i>}</span><button className="icon" aria-label={`Sil: ${e.title}`} onClick={() => removeExam(e.id)}><Trash2 size={16} /></button></li>
        })}
      </ul>
      {!exams.length && <p className="none">Tarihi ve konuları yaz, çalışmanı günlere böleyim. Adımlar Plan sayfasına düşer.</p>}
      <h2>Derslerin</h2>
      {life.cards.length ? <>
        <ul className="rows">{subjects(life).map((s) => <li key={s.name}><span>{s.name}<small>{s.cards} kart, %{Math.round(s.sits * 100)} oturdu</small><i className="meter"><i style={{ scale: `${s.sits} 1` }} /></i></span></li>)}</ul>
        <details><summary>Bütün kartlar ({life.cards.length})</summary><ul className="rows">{life.cards.map((c) => <li key={c.id}><span><Markdown text={c.front} /><small>{c.subject}</small></span><button className="icon" aria-label="Kartı sil" onClick={() => saveLife({ cards: life.cards.filter((x) => x.id !== c.id) })}><Trash2 size={16} /></button></li>)}</ul></details>
      </> : <p className="none">Testlerde yanlış yaptığın sorular buraya kendiliğinden gelir, unutmadan önce tekrar sorarım.</p>}
    </section>
  )
}
