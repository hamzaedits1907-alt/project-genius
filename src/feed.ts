// What the island and the little one hear from the main window.
import { emit, listen, type UnlistenFn } from '@tauri-apps/api/event'
import type { State } from './store'

export type Feed = { name: string; busy: boolean; work: { title: string; done: number; of: number } | null; ask: string; voice: { mode: string; heard: string; said: string } | null }

export function digest(s: State): Feed {
  const w = s.works.find((x) => x.state === 'running')
  return {
    name: s.settings.nick || 'Iris',
    busy: Object.keys(s.running).some((id) => !id.startsWith('work-')),
    work: w ? { title: w.title, done: w.done ?? 0, of: w.plan?.length ?? 0 } : null,
    ask: s.asking?.title ?? Object.values(s.asks)[0]?.title ?? '',
    voice: s.talking ? s.voiceNow : null,
  }
}

export function feed(hear: (f: Feed) => void): Promise<UnlistenFn> {
  const off = listen<Feed>('iris-feed', ({ payload }) => hear(payload))
  void off.then(() => emit('iris-hello'))
  return off
}
