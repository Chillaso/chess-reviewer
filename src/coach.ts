import { Chess, type Square } from 'chess.js'
import type { Color, GameMove, Line, MoveClass, PosEval } from './types'
import { forColor } from './scoring'
import { alignments, exchange, materialAlong, other, passTurn, playUci, threats, VALUE, winnable, type Target } from './tactics'

export const PIECE: Record<string, string> = {
  p: 'peón', n: 'caballo', b: 'alfil', r: 'torre', q: 'dama', k: 'rey',
}
const the = (t: string) => (t === 'r' || t === 'q' ? 'la ' : 'el ') + PIECE[t]
const toThe = (t: string) => (t === 'r' || t === 'q' ? 'a la ' : 'al ') + PIECE[t]
const at = (t: { type: string; square: string }) => `${the(t.type)} de ${t.square}`
const toAt = (t: { type: string; square: string }) => `${toThe(t.type)} de ${t.square}`
export const mark = (san: string, c: Color) => `[[${san}|${c}]]`
const pct = (n: number) => `${Math.round(n)} %`

const join = (items: string[]) => {
  if (items.length < 2) return items.join('')
  const head = items.slice(0, -1).join(', ')
  // «…, que estaba en peligro, y desarrolla…»: la coma cierra el inciso.
  return `${head}${/, que [^,]*$/.test(head) ? ',' : ''} y ${items[items.length - 1]}`
}

/** «Caballo de g1 a f3, captura el peón y da jaque»: qué pieza se ha movido. */
export function describeMove(m: GameMove): string {
  if (m.san.startsWith('O-O-O')) return 'Enroque largo'
  if (m.san.startsWith('O-O')) return 'Enroque corto'
  const name = PIECE[m.piece]
  let s = `${name[0].toUpperCase()}${name.slice(1)} de ${m.from} a ${m.to}`
  if (m.captured) s += `, captura ${the(m.captured)}`
  if (m.promotion) s += `, corona ${PIECE[m.promotion]}`
  if (m.san.endsWith('#')) s += ', jaque mate'
  else if (m.san.endsWith('+')) s += ', jaque'
  return s
}

function pointsName(n: number): string {
  if (n <= 1) return 'un peón'
  if (n === 2) return 'material por valor de dos peones'
  if (n === 3) return 'una pieza menor'
  if (n === 5) return 'una torre'
  if (n >= 100) return 'la partida'
  return `material por valor de ${n} puntos`
}

const isEndgame = (ch: Chess) => {
  let n = 0
  for (const row of ch.board()) for (const p of row) if (p && p.type !== 'p' && p.type !== 'k') n += VALUE[p.type]
  return n <= 26
}

const PLURAL: Record<string, string> = { p: 'peones', n: 'caballos', b: 'alfiles', r: 'torres', q: 'damas' }
const swap = (a: string, b: string) => (a === b ? `cambia ${PLURAL[a]}` : `cambia ${the(a)} por ${the(b)}`)

/**
 * Qué consigue una jugada, en frases en tercera persona, de lo más a lo menos importante.
 * `lastCapture` es la casilla donde el rival acaba de capturar, para reconocer una recaptura.
 */
export function features(fenBefore: string, uci: string, lastCapture?: string): string[] {
  const ch = new Chess(fenBefore)
  const me = ch.turn() as Color
  const endgame = isEndgame(ch)
  const from = uci.slice(0, 2) as Square
  const to = uci.slice(2, 4) as Square
  const flipped = passTurn(fenBefore)
  const wasThreatened = flipped ? winnable(flipped) : []
  const wasWinnable = winnable(fenBefore)
  const wasInCheck = ch.inCheck()
  const captureGain = exchangeWith(fenBefore, uci)
  const m = playUci(ch, uci)
  if (!m) return []
  const fen = ch.fen()
  if (ch.isCheckmate()) return ['da jaque mate']
  const out: string[] = []
  if (ch.isDraw()) out.push('deja la partida en tablas')
  if (m.promotion) out.push(`corona ${m.promotion === 'q' ? 'una dama' : PIECE[m.promotion]}`)

  const attackable = winnable(fen) // lo que el rival puede ganar ahora
  const safe = !attackable.some((t) => t.square === to)
  if (m.captured) {
    if (to === lastCapture && captureGain >= 0) out.push(`recupera el material capturando ${the(m.captured)}`)
    else if (captureGain >= VALUE[m.captured] && VALUE[m.captured] > 0) out.push(`gana ${the(m.captured)}`)
    else if (captureGain > 0) out.push(`captura ${the(m.captured)} y sale ganando en el cambio`)
    else if (safe || VALUE[m.piece] === VALUE[m.captured]) out.push(swap(m.piece, m.captured))
  }

  const now = threats(fen)
  const fresh = now.filter((t) => !wasWinnable.some((o) => o.square === t.square) && t.type !== 'k')
  const attacks = (t: Target) => ch.attackers(t.square, me).includes(to)
  const direct = fresh.filter(attacks)
  const givesCheck = ch.inCheck()
  // Con jaque no se puede «pasar»: se miran los ataques directos de la pieza movida.
  const checkTargets = givesCheck && safe ? directTargets(ch, to, me) : []
  if (safe && givesCheck && checkTargets.length) {
    out.push(`da jaque y a la vez ataca ${join(checkTargets.slice(0, 2).map(toAt))}`)
  } else if (safe && direct.filter((t) => t.type !== 'p').length >= 2) {
    out.push(`hace un ataque doble ${join(direct.filter((t) => t.type !== 'p').slice(0, 3).map(toAt))}`)
  } else if (givesCheck) {
    out.push('da jaque')
  }
  const discovered = fresh.filter((t) => !attacks(t) && t.type !== 'p')
  if (discovered.length) out.push(`descubre un ataque ${toAt(discovered[0])}`)

  if (safe) {
    for (const { front, back } of alignments(ch, to)) {
      if (front.type === 'k') { if (back.type !== 'p') out.push(`ensarta al rey y ${toAt(back)}`) }
      else if (front.type !== 'p' && back.type === 'k') out.push(`clava ${at(front)} contra el rey`)
      else if (front.type !== 'p' && back.type === 'q' && VALUE[m.piece] < 9 && front.type !== 'q') out.push(`clava ${at(front)} contra la dama`)
    }
    if (direct.length === 1 && direct[0].type !== 'p') out.push(`amenaza ${at(direct[0])}`)
    else if (direct.length === 1 && !out.length) out.push(`ataca ${at(direct[0])}`)
  }

  const saved = wasThreatened.filter((t) => t.type !== 'p')[0]
  if (saved && !wasInCheck) {
    if (saved.square === from) { if (safe && !m.captured) out.push(`pone a salvo ${the(saved.type)}, que estaba en peligro`) }
    else if (!attackable.some((t) => t.square === saved.square)) out.push(`protege ${at(saved)}, que estaba en peligro`)
  }
  if (wasInCheck && !out.length) out.push('responde al jaque')

  if (m.isKingsideCastle() || m.isQueensideCastle()) out.push('pone el rey a salvo y activa la torre')
  const home = me === 'w' ? '1' : '8'
  const full = Number(fenBefore.split(' ')[5])
  if ((m.piece === 'n' || m.piece === 'b') && from[1] === home && to[1] !== home && full <= 15) {
    out.push(`desarrolla ${the(m.piece)}${/^[c-f][3-6]$/.test(to) ? ' hacia el centro' : ''}`)
  }
  if (m.piece === 'p') {
    if (/^[de][45]$/.test(to) && full <= 15) out.push('ocupa el centro')
    else if (/^[cf][45]$/.test(to) && full <= 12) out.push('disputa el centro')
    if (isPassed(ch, to, me) && (endgame || Number(to[1]) === (me === 'w' ? 6 : 3) || Number(to[1]) === (me === 'w' ? 7 : 2))) {
      out.push('avanza un peón pasado')
    }
  }
  if (m.piece === 'r' && from[0] !== to[0]) {
    const pawns = [1, 2, 3, 4, 5, 6, 7, 8].map((r) => ch.get((to[0] + r) as Square)).filter((p) => p?.type === 'p')
    if (!pawns.length) out.push(`coloca la torre en la columna abierta ${to[0]}`)
    else if (pawns.every((p) => p!.color !== me)) out.push(`coloca la torre en la columna semiabierta ${to[0]}`)
  }
  if (m.piece === 'k' && endgame && centrality(to) > centrality(from)) out.push('activa el rey para el final')
  return out
}

function centrality(sq: string) {
  return -Math.max(Math.abs(sq.charCodeAt(0) - 100.5), Math.abs(Number(sq[1]) - 4.5))
}

function directTargets(ch: Chess, from: Square, me: Color) {
  const res: { type: string; square: Square }[] = []
  for (const row of ch.board()) for (const p of row) {
    if (!p || p.color === me || p.type === 'k' || p.type === 'p') continue
    const mover = ch.get(from)!
    if (!ch.attackers(p.square, me).includes(from)) continue
    const defended = ch.attackers(p.square, other(me)).length > 0
    if (!defended || VALUE[p.type] > VALUE[mover.type]) res.push({ type: p.type, square: p.square })
  }
  return res.sort((a, b) => VALUE[b.type] - VALUE[a.type])
}

function isPassed(ch: Chess, sq: Square, me: Color) {
  const dir = me === 'w' ? 1 : -1
  for (let f = sq.charCodeAt(0) - 1; f <= sq.charCodeAt(0) + 1; f++) {
    if (f < 97 || f > 104) continue
    for (let r = Number(sq[1]) + dir; r >= 1 && r <= 8; r += dir) {
      const p = ch.get((String.fromCharCode(f) + r) as Square)
      if (p && p.type === 'p' && p.color !== me) return false
    }
  }
  return true
}

/** Ganancia neta de una captura concreta. */
export function exchangeWith(fen: string, uci: string): number {
  const ch = new Chess(fen)
  const m = playUci(ch, uci)
  if (!m?.captured) return 0
  return VALUE[m.captured] - (ch.isGameOver() ? 0 : exchange(ch, m.to))
}

function sanOf(fen: string, uci?: string): string | undefined {
  if (!uci) return undefined
  return playUci(new Chess(fen), uci)?.san
}

function mateFor(line: Line | undefined, c: Color): number | null {
  if (line?.mate === undefined) return null
  return line.mate > 0 === (c === 'w') ? Math.abs(line.mate) : null
}

function standing(win: number): string {
  if (win >= 90) return 'mantiene una ventaja decisiva'
  if (win >= 65) return 'conserva la ventaja'
  if (win >= 57) return 'conserva una ligera ventaja'
  if (win >= 43) return 'mantiene la partida igualada'
  if (win >= 30) return 'aguanta en una posición algo peor'
  if (win >= 12) return 'resiste en una posición claramente peor'
  return 'es de lo mejor que queda en una posición muy difícil'
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1)

export interface CoachInput {
  move: GameMove
  cls: MoveClass
  before: PosEval
  after: PosEval
  loss: number
  opening?: string
  sacrificed?: Target | null
  /** Casilla donde el rival capturó en la jugada anterior. */
  lastCapture?: string
}

export function explain(i: CoachInput): string {
  const { move, cls, before, after } = i
  const c = move.color
  const best = before.lines[0]
  const bestUci = best?.pv[0]
  const bestSan = sanOf(move.fenBefore, bestUci)
  const gotWin = forColor(after.win, c)
  const did = features(move.fenBefore, move.uci, i.lastCapture)
  const whatItDoes = did.length ? cap(join(did.slice(0, 2))) + '.' : ''

  if (move.san.endsWith('#')) return 'Jaque mate. ¡Partida terminada!'

  switch (cls) {
    case 'book':
      return [`Jugada de libro${i.opening ? `: ${i.opening}` : ', conocida en la teoría de aperturas'}.`, whatItDoes].join(' ').trim()
    case 'forced':
      return ['Era la única jugada legal.', whatItDoes].join(' ').trim()
    case 'brilliant': {
      const mate = mateFor(after.lines[0], c)
      const gain = materialAlong(move.fenAfter, after.lines[0]?.pv ?? [], c) + (move.captured ? VALUE[move.captured] : 0)
      const why = mate ? `hay mate en ${mate}` : gain >= 1 ? 'recupera el material con intereses' : `la posición lo compensa: ${standing(gotWin)}`
      return `¡Sacrificio! Entrega ${at(i.sacrificed!)} y, aun así, funciona porque ${why}. ${whatItDoes}`.trim()
    }
    case 'great': {
      const alt = before.lines.find((l) => l.pv[0] !== move.uci)
      const altSan = alt && sanOf(move.fenBefore, alt.pv[0])
      const altWin = alt && forColor(altPct(alt), c)
      const only = altSan && altWin !== undefined
        ? `Era la única buena: con la siguiente opción, ${mark(altSan, c)}, la probabilidad bajaba del ${pct(gotWin)} al ${pct(altWin)}.` : ''
      return [whatItDoes, only].join(' ').trim()
    }
    case 'best': case 'excellent': case 'good': {
      const mate = mateFor(after.lines[0], c)
      const parts = [whatItDoes || `${cap(standing(gotWin))}.`]
      if (mate) parts.push(`Lleva a mate en ${mate}.`)
      if (cls === 'good' && bestSan) {
        const f = features(move.fenBefore, bestUci!, i.lastCapture)
        parts.push(`Algo más precisa era ${mark(bestSan, c)}${f.length ? `, que ${f[0]}` : ''}.`)
      }
      return parts.join(' ')
    }
    default:
      return explainBad(i, bestSan)
  }
}

function altPct(l: Line) {
  if (l.mate !== undefined) return l.mate > 0 ? 100 : 0
  return 100 / (1 + Math.exp(-0.00368208 * Math.max(-1000, Math.min(1000, l.cp ?? 0))))
}

/** Ideas demasiado generales para explicar por qué una jugada es mala. */
const VAGUE = /^(desarrolla|ocupa|disputa|cambia|recupera|coloca|pone el rey|responde|protege|pone a salvo|ataca el peón)/

function explainBad({ move, before, after, loss, lastCapture }: CoachInput, bestSan?: string): string {
  const mine = move.captured ? move.to : undefined
  const c = move.color
  const opp = other(c)
  const best = before.lines[0]
  const reply = after.lines[0]
  const replyUci = reply?.pv[0]
  const replySan = sanOf(move.fenAfter, replyUci)
  const parts: string[] = []

  const mateAgainst = mateFor(reply, opp)
  const hadMate = mateFor(best, c)
  const wasMated = mateFor(best, opp)
  const played = (move.captured ? VALUE[move.captured] : 0) + materialAlong(move.fenAfter, reply?.pv ?? [], c)
  const ideal = materialAlong(move.fenBefore, best?.pv ?? [], c)

  // La línea del motor puede cortarse a mitad de un cambio: si la probabilidad apenas baja,
  // no se afirma que se pierda una pieza.
  const believable = (points: number) => points < 3 || loss >= 12

  if (after.terminal === 'draw') {
    parts.push('Deja la partida en tablas cuando había algo mejor.')
  } else if (mateAgainst && !wasMated && replySan) {
    parts.push(mateAgainst === 1
      ? `Permite mate a la siguiente con ${mark(replySan, opp)}.`
      : `Permite mate en ${mateAgainst}, empezando por ${mark(replySan, opp)}.`)
  } else if (hadMate && !mateFor(reply, c) && bestSan) {
    parts.push(`Había mate en ${hadMate} con ${mark(bestSan, c)} y se escapa.`)
  } else if (played <= -1 && played < ideal && believable(-played) && replyUci && replySan) {
    const hit = winnable(move.fenAfter).find((t) => t.square === replyUci.slice(2, 4))
    if (hit && hit.gain >= 1) {
      const defended = new Chess(move.fenAfter).attackers(hit.square, c).length > 0
      const where = hit.square === move.to ? `Lleva ${the(hit.type)} a una casilla donde se puede capturar`
        : `Deja ${at(hit)} ${defended ? 'mal defendid' : 'sin defensa'}${defended ? (hit.type === 'r' || hit.type === 'q' ? 'a' : 'o') : ''}`
      parts.push(`${where}: ${mark(replySan, opp)} gana ${pointsName(hit.gain)}.`)
    } else {
      const f = features(move.fenAfter, replyUci, mine)
      parts.push(`Permite ${mark(replySan, opp)}${f.length ? `, que ${f[0]}` : ''}, y acaba costando ${pointsName(-played)}.`)
    }
  } else if (ideal >= 1 && ideal > played && believable(ideal - Math.max(0, played)) && bestSan) {
    parts.push(`Deja pasar la ocasión de ganar ${pointsName(ideal - Math.max(0, played))}.`)
  } else if (replySan) {
    const f = features(move.fenAfter, replyUci!, mine).filter((x) => !VAGUE.test(x))
    parts.push(f.length
      ? `Da al rival la opción de ${mark(replySan, opp)}, que ${f[0]}.`
      : `Empeora la posición aunque no pierda material; la mejor respuesta es ${mark(replySan, opp)}.`)
  }

  if (bestSan) {
    const f = features(move.fenBefore, best.pv[0], lastCapture)
    parts.push(`Lo mejor era ${mark(bestSan, c)}: ${f.length ? join(f.slice(0, 2)) : standing(forColor(before.win, c))}.`)
  }
  return parts.join(' ')
}

/** Texto sin marcas, listo para leer en voz alta. */
export function spoken(text: string): string {
  return text.replace(/\[\[([^|\]]+)\|[wb]\]\]/g, (_, san: string) => speakSan(san)).replace(/ %/g, ' por ciento')
}

export function speakSan(san: string): string {
  if (san.startsWith('O-O-O')) return 'enroque largo'
  if (san.startsWith('O-O')) return 'enroque corto'
  const m = /^([KQRBN])?([a-h]?[1-8]?)(x)?([a-h][1-8])(?:=([QRBN]))?([+#])?/.exec(san)
  if (!m) return san
  const piece = m[1] ? PIECE[m[1].toLowerCase()] : 'peón'
  return [piece, m[3] ? 'por' : 'a', m[4], m[5] ? `corona ${PIECE[m[5].toLowerCase()]}` : '', m[6] === '#' ? 'mate' : m[6] ? 'jaque' : '']
    .filter(Boolean).join(' ')
}
