import type { PosEval } from './types'

const KEY = 'repaso'
export type Level = 'fast' | 'normal' | 'deep'
export const LEVELS: Record<Level, { label: string; nodes: number }> = {
  fast: { label: 'Rápido', nodes: 120_000 },
  normal: { label: 'Normal', nodes: 400_000 },
  deep: { label: 'Profundo', nodes: 1_500_000 },
}

export interface Settings { user: string; level: Level; voice: boolean }

function read<T>(name: string, fallback: T): T {
  try { return JSON.parse(localStorage.getItem(`${KEY}:${name}`) ?? 'null') ?? fallback } catch { return fallback }
}
function write(name: string, value: unknown) {
  try { localStorage.setItem(`${KEY}:${name}`, JSON.stringify(value)); return true } catch { return false }
}

export const loadSettings = (): Settings => ({ user: '', level: 'normal', voice: false, ...read('settings', {}) })
export const saveSettings = (s: Settings) => { write('settings', s) }

export interface Saved { pgn: string; level: Level; at: number; white: string; black: string; result: string; accuracy: [number, number]; evals: PosEval[] }

export const loadSaved = (): Saved[] => read<Saved[]>('reviews', [])

/** Guarda las últimas revisiones; si no caben, va soltando las más antiguas. */
export function saveReview(entry: Saved) {
  const small = { ...entry, evals: entry.evals.map((e) => ({ ...e, lines: e.lines.map((l) => ({ ...l, pv: l.pv.slice(0, 10) })) })) }
  let list = [small, ...loadSaved().filter((s) => s.pgn !== entry.pgn)].slice(0, 15)
  while (list.length && !write('reviews', list)) list = list.slice(0, -1)
}
