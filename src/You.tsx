import { Check, Minus, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Body } from './Body'
import { cut } from './cut'
import { Friends } from './Friends'
import { addDays, day, weekStart } from './events'
import { addGoal, levelAt, mark, needs, saveLife, streak, today, WEAR, xp } from './life'
import { patch, useIris } from './store'

const WEEKS = 12

export function YouPage() {
  const life = useIris((s) => s.life)
  const name = useIris((s) => s.settings.name)
  const [title, setTitle] = useState('')
  const [target, setTarget] = useState('')
  const x = xp(life)
  const level = levelAt(x)
  const from = addDays(weekStart(new Date()), -7 * (WEEKS - 1))
  const days = Array.from({ length: WEEKS * 7 }, (_, i) => day(addDays(from, i)))
  const bin = (id: string, t: string) => <button className="icon" aria-label={`Sil: ${t}`} onClick={() => saveLife({ goals: life.goals.filter((g) => g.id !== id) })}><Trash2 size={16} /></button>
  return (
    <section className="page">
      <h1>{name || 'Sen'}</h1>
      <div className="you-top">
        <Body size={150} wear={life.wear} />
        <div>
          <h2>{level}. seviye</h2>
          <i className="meter"><i style={{ scale: `${(x - needs(level)) / (needs(level + 1) - needs(level))} 1` }} /></i>
          <small>Sonraki seviyeye {Math.ceil(needs(level + 1) - x)} puan. Çalıştıkça, görev ve alışkanlık bitirdikçe artar.</small>
          <div className="row">
            {WEAR.map((w) => <button key={w.id} disabled={level < w.level} aria-pressed={life.wear === w.id} className={life.wear === w.id ? 'primary' : ''} onClick={() => saveLife({ wear: life.wear === w.id ? '' : w.id })}>{w.name}{level < w.level && `, ${w.level}. seviye`}</button>)}
          </div>
        </div>
      </div>
      <div className="row"><button className="primary large" onClick={() => patch({ film: 'week' })}>Haftanı izle</button><button className="large" onClick={() => patch({ film: 'day' })}>Bugünü izle</button></div>
      <h2>Alışkanlıklar ve hedefler</h2>
      <form className="add" onSubmit={(e) => { e.preventDefault(); if (title.trim()) addGoal(title.trim(), Number(target) > 0 ? Number(target) : undefined); setTitle(''); setTarget('') }}>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Mesela: Kitap oku" aria-label="Alışkanlık ya da hedef" />
        <input type="number" min={1} style={{ width: 130, flex: 'none' }} value={target} onChange={(e) => setTarget(e.target.value)} placeholder="Hedef sayı" aria-label="Hedef sayı, istersen" />
        <button className="primary">Ekle</button>
      </form>
      <ul className="rows">
        {life.goals.map((g) => g.target ? (
          <li key={g.id}><span>{g.title}<small>{g.count} / {g.target}{g.count >= g.target && ', tamam'}</small><i className="meter"><i style={{ scale: `${Math.min(1, g.count / g.target)} 1` }} /></i></span><button className="icon" aria-label="Bir azalt" onClick={() => mark(g.id, -1)}><Minus size={16} /></button><button className="icon" aria-label="Bir artır" onClick={() => mark(g.id)}><Plus size={18} /></button>{bin(g.id, g.title)}</li>
        ) : (
          <li key={g.id}><button className="tick" role="checkbox" aria-checked={g.marks.includes(today())} aria-label={g.title} onClick={() => mark(g.id)}>{g.marks.includes(today()) && <Check size={14} strokeWidth={3} />}</button><span>{g.title}<small>{streak(g.marks) ? `${streak(g.marks)} gündür üst üste` : 'Bugün başla'}</small></span><div className="weeks" aria-hidden>{days.map((d) => <i key={d} className={d > today() ? 'later' : g.marks.includes(d) ? 'on' : ''} />)}</div>{bin(g.id, g.title)}</li>
        ))}
      </ul>
      {!life.goals.length && <p className="none">Sayı yazarsan hedef olur, yazmazsan her gün işaretlediğin bir alışkanlık.</p>}
      <Friends />
      <button className="quiet" style={{ justifySelf: 'start' }} onClick={() => cut(() => patch({ view: 'memory' }))}>Iris'in senin hakkında bildikleri</button>
    </section>
  )
}
