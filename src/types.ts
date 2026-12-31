export type Color = 'w' | 'b'

/** Una línea del motor. Puntuación siempre desde el lado blanco. */
export interface Line {
  cp?: number
  /** Jugadas hasta el mate: positivo si lo dan las blancas, negativo si las negras. */
  mate?: number
  pv: string[]
}

export interface PosEval {
  lines: Line[]
  /** Probabilidad (0–100) de que ganen las blancas; las tablas cuentan como media victoria. */
  win: number
  terminal?: 'mate' | 'draw'
}

export type MoveClass =
  | 'brilliant' | 'great' | 'best' | 'excellent' | 'good' | 'book'
  | 'inaccuracy' | 'mistake' | 'miss' | 'blunder' | 'forced'

export interface GameMove {
  san: string
  uci: string
  from: string
  to: string
  color: Color
  piece: string
  captured?: string
  promotion?: string
  fenBefore: string
  fenAfter: string
  /** Reloj tras la jugada, en segundos. */
  clock?: number
}

export interface Game {
  pgn: string
  headers: Record<string, string>
  startFen: string
  moves: GameMove[]
}

export interface MoveReview {
  cls: MoveClass
  /** Puntos de probabilidad perdidos frente a la mejor jugada. */
  loss: number
  accuracy: number
  bestUci?: string
  bestSan?: string
  /** Texto del tutor; las jugadas van marcadas como [[san|color]]. */
  text: string
}

export interface PlayerSummary {
  accuracy: number
  counts: Record<MoveClass, number>
  phases: { opening?: number; middlegame?: number; endgame?: number }
  pieces: Record<string, number>
}

export interface Review {
  evals: PosEval[]
  moves: MoveReview[]
  opening?: { eco: string; name: string }
  white: PlayerSummary
  black: PlayerSummary
}
