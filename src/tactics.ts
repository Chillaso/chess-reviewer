import { Chess, type Move, type Square } from 'chess.js'
import type { Color } from './types'

export const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 }
export const other = (c: Color): Color => (c === 'w' ? 'b' : 'w')

export interface Target { square: Square; type: string; gain: number }

/** Lo que gana el bando que mueve capturando en `sq`, tras todos los cambios en esa casilla. */
export function exchange(ch: Chess, sq: Square): number {
  const caps = ch.moves({ verbose: true }).filter((m) => m.to === sq && m.captured)
  if (!caps.length) return 0
  caps.sort((a, b) => VALUE[a.piece] - VALUE[b.piece])
  const m = caps.find((c) => !c.promotion || c.promotion === 'q')!
  ch.move(m)
  const gain = VALUE[m.captured!] + (m.promotion ? 8 : 0) - exchange(ch, sq)
  ch.undo()
  return Math.max(0, gain)
}

/** Piezas del rival que el bando que mueve puede ganar ahora mismo, de más a menos valiosa. */
export function winnable(fen: string): Target[] {
  const ch = new Chess(fen)
  const squares = new Map<Square, string>()
  for (const m of ch.moves({ verbose: true })) {
    if (m.captured && !m.isEnPassant()) squares.set(m.to, m.captured)
  }
  return [...squares]
    .map(([square, type]) => ({ square, type, gain: exchange(ch, square) }))
    .filter((t) => t.gain > 0)
    .sort((a, b) => b.gain - a.gain)
}

/** La misma posición con el turno cambiado, o null si no sería legal. */
export function passTurn(fen: string): string | null {
  const ch = new Chess(fen)
  if (ch.inCheck()) return null
  const p = fen.split(' ')
  p[1] = p[1] === 'w' ? 'b' : 'w'
  p[3] = '-'
  const flipped = p.join(' ')
  try {
    new Chess(flipped)
    return flipped
  } catch {
    return null
  }
}

/** Lo que amenaza capturar quien acaba de mover, si el rival no hiciera nada. */
export function threats(fenAfter: string): Target[] {
  const flipped = passTurn(fenAfter)
  return flipped ? winnable(flipped) : []
}

/** Pieza propia entregada a propósito: el rival puede ganarla y no se recupera enseguida. */
export function sacrifice(fenAfter: string, captured?: string): Target | null {
  const already = captured ? VALUE[captured] : 0
  for (const t of winnable(fenAfter)) {
    if (VALUE[t.type] < 3 || t.gain - already < 2) continue
    const ch = new Chess(fenAfter)
    const caps = ch.moves({ verbose: true }).filter((m) => m.to === t.square && m.captured)
    // Solo cuenta si aceptar no devuelve el material a la jugada siguiente.
    const real = caps.every((c) => {
      ch.move(c)
      const back = ch.isGameOver() ? 0 : winnable(ch.fen())[0]?.gain ?? 0
      ch.undo()
      return VALUE[t.type] - already - back >= 2
    })
    if (real) return t
  }
  return null
}

/** Balance de material (para `color`) al final de la secuencia, en una posición tranquila. */
export function materialAlong(fen: string, ucis: string[], color: Color): number {
  const ch = new Chess(fen)
  let balance = 0
  let quiet = 0
  for (const uci of ucis.slice(0, 10)) {
    const m = playUci(ch, uci)
    if (!m) break
    const delta = (m.captured ? VALUE[m.captured] : 0) + (m.promotion ? VALUE[m.promotion] - 1 : 0)
    if (!delta && !m.san.includes('+')) quiet = balance
    balance += m.color === color ? delta : -delta
    if (ch.isGameOver()) return balance
  }
  return quiet
}

export function playUci(ch: Chess, uci: string): Move | null {
  try {
    return ch.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
  } catch {
    return null
  }
}

const DIRS: Record<string, number[][]> = {
  b: [[1, 1], [1, -1], [-1, 1], [-1, -1]],
  r: [[1, 0], [-1, 0], [0, 1], [0, -1]],
}
DIRS.q = [...DIRS.b, ...DIRS.r]

/** Pares de piezas rivales alineadas ante un alfil, torre o dama. */
export function alignments(ch: Chess, from: Square) {
  const piece = ch.get(from)
  const out: { front: { type: string; square: Square }; back: { type: string; square: Square } }[] = []
  if (!piece || !DIRS[piece.type]) return out
  for (const [df, dr] of DIRS[piece.type]) {
    let f = from.charCodeAt(0) + df
    let r = Number(from[1]) + dr
    let front: { type: string; square: Square } | null = null
    while (f >= 97 && f <= 104 && r >= 1 && r <= 8) {
      const square = (String.fromCharCode(f) + r) as Square
      const p = ch.get(square)
      if (p) {
        if (p.color === piece.color) break
        if (front) { out.push({ front, back: { type: p.type, square } }); break }
        front = { type: p.type, square }
      }
      f += df
      r += dr
    }
  }
  return out
}
