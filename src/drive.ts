export type Mode = 'start' | 'listen' | 'hear' | 'think' | 'talk'
/** What the orb follows. Written by the voice on every frame, so it is not React state. All from 0 to 1. */
export const drive = { mode: 'start' as Mode, level: 0, low: 0, high: 0 }
