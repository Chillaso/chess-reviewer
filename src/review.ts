import { Chess } from 'chess.js'
import type { Color, Game, GameMove, MoveClass, MoveReview, PlayerSummary, PosEval, Review } from './types'
import type { Engine } from './engine'
import type { Openings } from './openings'
import { classByLoss, forColor, gameAccuracy, moveAccuracy, winPct } from './scoring'
import { exchangeWith, explain } from './coach'
import { playUci, sacrifice, VALUE } from './tactics'

export const CLASSES: MoveClass[] = [
  'brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder', 'forced',
]

/** Posiciones acabadas: no hace falta (ni se puede) preguntar al motor. */
export function terminalEval(fen: string): PosEval | null {
  const ch = new Chess(fen)
  if (ch.isCheckmate()) return { lines: [], win: ch.turn() === 'w' ? 0 : 100, terminal: 'mate' }
  if (ch.isStalemate() || ch.isInsufficientMaterial()) return { lines: [], win: 50, terminal: 'draw' }
  return null
}

export interface JudgeInput {
  move: GameMove
  before: PosEval
  after: PosEval
  previous?: { move: GameMove; cls: MoveClass }
  inBook?: boolean
  opening?: string
}

/** Clasifica una jugada y redacta la explicación del tutor. */
export function judge({ move, before, after, previous, inBook, opening }: JudgeInput): MoveReview {
  const c = move.color
  const bestUci = before.lines[0]?.pv[0]
  const isBest = bestUci === move.uci
  const ideal = forColor(before.win, c)
  const got = forColor(after.win, c)
  const mates = move.san.endsWith('#')
  const loss = isBest || mates ? 0 : Math.max(0, ideal - got)
  const ch = new Chess(move.fenBefore)
  const alt = before.lines.find((l) => l.pv[0] !== move.uci)
  const altWin = alt ? forColor(winPct(alt), c) : undefined
  const recapture = !!move.captured && previous?.move.to === move.to && !!previous.move.captured
  let sacrificed = null
  let cls: MoveClass

  if (inBook && loss < 10) cls = 'book'
  else if (ch.moves().length === 1) cls = 'forced'
  else if (mates) cls = 'best'
  else {
    cls = isBest ? 'best' : classByLoss(loss)
    if (loss < 2 && got >= 50 && !move.promotion && (altWin ?? 0) < 95) sacrificed = sacrifice(move.fenAfter, move.captured)
    if (sacrificed) cls = 'brilliant'
    else if (isBest && altWin !== undefined && got - altWin >= 10 && got >= 40 && !recapture && exchangeWith(move.fenBefore, move.uci) < 2) {
      cls = 'great'
    } else if (loss >= 10 && got >= 45 && previous && ['mistake', 'blunder', 'miss'].includes(previous.cls)) {
      cls = 'miss'
    }
  }
  return {
    cls, loss, accuracy: moveAccuracy(loss), bestUci,
    bestSan: bestUci ? playUci(ch, bestUci)?.san : undefined,
    text: explain({ move, cls, before, after, loss, opening, sacrificed, lastCapture: previous?.move.captured ? previous.move.to : undefined }),
  }
}

export interface AnalyseOptions {
  nodes: number
  signal: AbortSignal
  onProgress: (done: number, total: number) => void
}

/** Reparte las posiciones de la partida entre varios motores. */
export async function evaluateGame(game: Game, engines: Engine[], opts: AnalyseOptions): Promise<PosEval[]> {
  const fens = [game.startFen, ...game.moves.map((m) => m.fenAfter)]
  const ucis = game.moves.map((m) => m.uci)
  const evals = new Array<PosEval>(fens.length)
  let next = 0
  let done = 0
  await Promise.all(engines.map(async (engine) => {
    while (next < fens.length) {
      opts.signal.throwIfAborted()
      const i = next++
      evals[i] = terminalEval(fens[i]) ?? await engine.search(game.startFen, ucis.slice(0, i), { nodes: opts.nodes })
      opts.signal.throwIfAborted()
      opts.onProgress(++done, fens.length)
    }
  }))
  return evals
}

export function buildReview(game: Game, evals: PosEval[], openings: Openings | null): Review {
  const moves: MoveReview[] = []
  let opening: Review['opening']
  game.moves.forEach((move, i) => {
    // Se mira la posición, no el orden de jugadas: así cuentan las transposiciones.
    const hit = i < 40 ? openings?.lookup(move.fenAfter) : null
    if (hit && hit !== 'line') opening = hit
    moves.push(judge({
      move, before: evals[i], after: evals[i + 1], inBook: !!hit, opening: opening?.name,
      previous: i ? { move: game.moves[i - 1], cls: moves[i - 1].cls } : undefined,
    }))
  })
  return {
    evals, moves, opening,
    white: summarise(game, evals, moves, 'w'),
    black: summarise(game, evals, moves, 'b'),
  }
}

/** Fase de la jugada: apertura hasta la 10, final cuando quedan pocas piezas. */
export function phaseOf(m: GameMove): 'opening' | 'middlegame' | 'endgame' {
  let material = 0
  for (const ch of m.fenBefore.split(' ')[0].toLowerCase()) if ('nbrq'.includes(ch)) material += VALUE[ch]
  if (material <= 26) return 'endgame'
  return Number(m.fenBefore.split(' ')[5]) <= 10 ? 'opening' : 'middlegame'
}

function summarise(game: Game, evals: PosEval[], moves: MoveReview[], color: Color): PlayerSummary {
  const wins = evals.map((e) => e.win)
  const counts = Object.fromEntries(CLASSES.map((c) => [c, 0])) as Record<MoveClass, number>
  const pieces: Record<string, number> = {}
  const mine: { ply: number; accuracy: number; phase: string }[] = []
  game.moves.forEach((m, i) => {
    if (m.color !== color) return
    counts[moves[i].cls]++
    pieces[m.piece] = (pieces[m.piece] ?? 0) + 1
    mine.push({ ply: i, accuracy: moves[i].accuracy, phase: phaseOf(m) })
  })
  const phase = (p: string) => {
    const l = mine.filter((m) => m.phase === p)
    return l.length ? l.reduce((a, m) => a + m.accuracy, 0) / l.length : undefined
  }
  return {
    accuracy: gameAccuracy(wins, mine), counts, pieces,
    phases: { opening: phase('opening'), middlegame: phase('middlegame'), endgame: phase('endgame') },
  }
}
