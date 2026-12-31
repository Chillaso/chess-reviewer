import type { Color, Line, MoveClass } from './types'

/** Convierte la evaluación del motor en probabilidad de victoria (fórmula pública de lichess). */
export function winPct(line: Line): number {
  if (line.mate !== undefined) return line.mate > 0 ? 100 : 0
  const cp = Math.max(-1000, Math.min(1000, line.cp ?? 0))
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1)
}

export const forColor = (whiteWin: number, c: Color) => (c === 'w' ? whiteWin : 100 - whiteWin)

/** Límites por probabilidad perdida, los mismos que documenta chess.com. */
export function classByLoss(loss: number): MoveClass {
  if (loss < 2) return 'excellent'
  if (loss < 5) return 'good'
  if (loss < 10) return 'inaccuracy'
  if (loss < 20) return 'mistake'
  return 'blunder'
}

export function moveAccuracy(loss: number): number {
  return Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669))
}

/** Precisión de la partida: mezcla de media ponderada por volatilidad y media armónica (lichess). */
export function gameAccuracy(wins: number[], moves: { ply: number; accuracy: number }[]): number {
  if (!moves.length) return 100
  const size = Math.max(2, Math.min(8, Math.floor(wins.length / 10)))
  const weightAt = (ply: number) => {
    const end = Math.max(size, ply + 2)
    const win = wins.slice(end - size, end)
    const mean = win.reduce((a, b) => a + b, 0) / win.length
    const sd = Math.sqrt(win.reduce((a, b) => a + (b - mean) ** 2, 0) / win.length)
    return Math.max(0.5, Math.min(12, sd))
  }
  let sum = 0, weights = 0, inverse = 0
  for (const m of moves) {
    const w = weightAt(m.ply)
    sum += w * m.accuracy
    weights += w
    inverse += 1 / Math.max(1, m.accuracy)
  }
  return (sum / weights + moves.length / inverse) / 2
}
