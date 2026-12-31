import { Chess, DEFAULT_POSITION } from 'chess.js'
import type { Game } from './types'

/** Separa un fichero con varias partidas. */
export function splitPgn(text: string): string[] {
  return text.replace(/\r/g, '').trim().split(/\n\s*\n(?=\[)/).map((s) => s.trim()).filter(Boolean)
}

export function parsePgn(raw: string): Game {
  const pgn = raw.replace(/\r/g, '').replace(/\u00a0/g, ' ').trim()
  const variant = /\[Variant\s+"([^"]+)"\]/i.exec(pgn)?.[1]
  if (variant && !/^(standard|chess|from position)$/i.test(variant)) {
    throw new Error(`Esta partida es de una variante (${variant}); solo se pueden revisar partidas de ajedrez normal.`)
  }
  const ch = new Chess()
  try {
    ch.loadPgn(pgn)
  } catch {
    throw new Error('No se ha podido leer la partida. Comprueba que el PGN está completo.')
  }
  const history = ch.history({ verbose: true })
  if (!history.length) throw new Error('El texto no contiene ninguna jugada.')
  const clocks = new Map<string, number>()
  for (const { fen, comment } of ch.getComments()) {
    const m = /\[%clk\s+(\d+):(\d+):([\d.]+)\]/.exec(comment ?? '')
    if (m) clocks.set(fen, Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]))
  }
  const headers: Record<string, string> = {}
  for (const [k, v] of Object.entries(ch.getHeaders())) if (v && v !== '?' && v !== '????.??.??') headers[k] = v
  return {
    pgn,
    headers,
    startFen: history[0].before ?? DEFAULT_POSITION,
    moves: history.map((m) => ({
      san: m.san, uci: m.lan, from: m.from, to: m.to, color: m.color, piece: m.piece,
      captured: m.captured, promotion: m.promotion, fenBefore: m.before, fenAfter: m.after,
      clock: clocks.get(m.after),
    })),
  }
}
