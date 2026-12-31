import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { parsePgn, splitPgn } from '../src/game'
import { archives, monthGames, namesIn, parseShared } from '../src/chesscom'
import { classByLoss, gameAccuracy, winPct } from '../src/scoring'
import { makeOpenings, spanishName } from '../src/openings'
import { exchange, sacrifice, winnable } from '../src/tactics'
import { features, spoken } from '../src/coach'
import { judge, terminalEval } from '../src/review'
import { parseInfo } from '../src/engine'
import type { Line, PosEval } from '../src/types'
import { Chess } from 'chess.js'

const ev = (...lines: Line[]): PosEval => ({ lines, win: winPct(lines[0]) })
const book = makeOpenings(JSON.parse(readFileSync('public/openings.json', 'utf8')))
const at = (moves: string) => { const c = new Chess(); moves.split(' ').filter(Boolean).forEach((m) => c.move(m)); return c }

describe('importar', () => {
  it('lee PGN de chess.com con relojes', () => {
    const g = parsePgn('[White "Ana"]\n[Black "Luis"]\n\n1. e4 {[%clk 0:03:00]} 1... e5 {[%clk 0:02:58.9]} 2. Nf3 {[%clk 0:02:57]} *')
    expect(g.headers.White).toBe('Ana')
    expect(g.moves.map((m) => m.uci)).toEqual(['e2e4', 'e7e5', 'g1f3'])
    expect(g.moves[1].clock).toBeCloseTo(178.9)
  })
  it('rechaza textos sin partida y variantes', () => {
    expect(() => parsePgn('hola')).toThrow()
    expect(() => parsePgn('[Variant "Atomic"]\n\n1. e4 *')).toThrow(/variante/)
  })
  it('separa varias partidas', () => {
    expect(splitPgn('[Event "a"]\n\n1. e4 *\n\n[Event "b"]\n\n1. d4 *')).toHaveLength(2)
  })
  it('entiende enlaces y textos compartidos', () => {
    for (const path of ['game/185820408402', 'game/live/185820408402', 'live/game/185820408402', 'es/game/185820408402', 'analysis/game/live/185820408402']) {
      expect(parseShared(`Mira esta partida: Ana_1 vs Luis-2 - https://www.chess.com/${path}?move=3`))
        .toEqual({ kind: 'chesscom', id: '185820408402', names: ['Ana_1', 'Luis-2'] })
    }
    expect(parseShared('https://lichess.org/abcdEFGH1234')).toEqual({ kind: 'lichess', id: 'abcdEFGH' })
    expect(parseShared('1. e4 e5').kind).toBe('pgn')
    expect(parseShared('Partida\n[White "Ana"]\n\n1. e4 *')).toEqual({ kind: 'pgn', games: ['[White "Ana"]\n\n1. e4 *'] })
    expect(parseShared('buenas').kind).toBe('unknown')
  })
  it('saca los nombres en otros idiomas', () => {
    expect(namesIn('Partie: jojo2go gegen RiCk_Prime_C137 - ')).toEqual(['jojo2go', 'RiCk_Prime_C137'])
    expect(namesIn('Guarda: jojo2go kontra RiCk_Prime -')).toEqual(['jojo2go', 'RiCk_Prime'])
  })
})

describe('historial de chess.com', () => {
  afterEach(() => { vi.unstubAllGlobals() })
  const base = 'https://api.chess.com/pub/player/ana/games'
  const reply = (status: number, body: unknown) => {
    const f = vi.fn(async (_url: string, _o?: RequestInit) => new Response(JSON.stringify(body), { status }))
    vi.stubGlobal('fetch', f)
    return f
  }
  it('mira siempre el mes en curso aunque la lista vaya atrasada, y sin caché', async () => {
    const f = reply(200, { archives: [`${base}/2026/11`, `${base}/2026/12`] })
    expect(await archives('Ana', new Date('2027-01-01T10:00:00Z'))).toEqual([`${base}/2027/01`, `${base}/2026/12`, `${base}/2026/11`])
    expect(await archives('Ana', new Date('2026-12-31T10:00:00Z'))).toEqual([`${base}/2026/12`, `${base}/2026/11`])
    expect(f.mock.calls[0][1]).toEqual({ cache: 'no-store' })
  })
  it('un mes sin partidas todavía no es un error', async () => {
    reply(404, {})
    expect(await monthGames(`${base}/2027/01`)).toEqual([])
  })
})

describe('puntuación', () => {
  it('probabilidad y límites', () => {
    expect(winPct({ cp: 0, pv: [] })).toBe(50)
    expect(winPct({ mate: -3, pv: [] })).toBe(0)
    expect([1, 3, 7, 15, 30].map(classByLoss)).toEqual(['excellent', 'good', 'inaccuracy', 'mistake', 'blunder'])
  })
  it('una partida perfecta tiene precisión 100', () => {
    expect(gameAccuracy([50, 50, 50, 50], [{ ply: 0, accuracy: 100 }, { ply: 2, accuracy: 100 }])).toBeCloseTo(100)
  })
  it('lee la salida del motor desde el lado blanco', () => {
    expect(parseInfo('info depth 10 seldepth 12 multipv 2 score cp 35 nodes 1 pv e7e5 g1f3', -1))
      .toEqual({ index: 1, depth: 10, line: { cp: -35, pv: ['e7e5', 'g1f3'] } })
    expect(parseInfo('info depth 10 score cp 35 lowerbound pv e7e5', 1)).toBeNull()
  })
})

describe('aperturas', () => {
  it('reconoce y traduce', () => {
    expect(book.lookup(at('e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6').fen())).toMatchObject({ name: 'Defensa siciliana: variante Najdorf' })
    expect(book.lookup(at('e4 e5 Nf3 Nc6 Bb5').fen())).toMatchObject({ name: 'Apertura española' })
    expect(book.lookup(at('a4 h5 Ra3 Rh6 Rh3').fen())).toBeNull()
    expect(spanishName('French Defense: Winawer Variation')).toBe('Defensa francesa: variante Winawer')
  })
})

describe('táctica y tutor', () => {
  it('calcula cambios', () => {
    expect(exchange(new Chess('4k3/8/3p4/4n3/8/5N2/8/4K3 w - - 0 1'), 'e5')).toBe(0)
    expect(winnable('4k3/8/8/4n3/8/5N2/8/4K3 w - - 0 1')).toEqual([{ square: 'e5', type: 'n', gain: 3 }])
  })
  it('distingue un sacrificio de un cambio', () => {
    // Mate de Legal: 5.Nxe5 entrega la dama.
    const legal = at('e4 e5 Nf3 d6 Bc4 Bg4 Nc3 g6 Nxe5')
    expect(sacrifice(legal.fen(), 'p')).toMatchObject({ type: 'q', square: 'd1' })
    expect(sacrifice(at('e4 e5 Nf3 Nc6 Bb5 a6 Bxc6').fen(), 'n')).toBeNull()
  })
  it('describe ideas', () => {
    expect(features(at('').fen(), 'g1f3')).toContain('desarrolla el caballo hacia el centro')
    expect(features('r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1', 'b5c7').join()).toContain('da jaque y a la vez ataca a la torre de a8')
    expect(features('4k3/8/8/4n3/8/8/8/3RK3 w - - 0 1', 'd1d5').join()).toContain('amenaza el caballo de e5')
    expect(features('4k3/8/2n5/8/8/8/8/4KB2 w - - 0 1', 'f1b5').join()).toContain('clava el caballo de c6 contra el rey')
  })
  it('lee las jugadas en voz alta', () => {
    expect(spoken('Mejor [[Nxf7+|w]] y [[O-O|b]].')).toBe('Mejor caballo por f7 jaque y enroque corto.')
  })
})

describe('juzgar', () => {
  const play = (moves: string) => parsePgn(moves).moves.at(-1)!
  it('mate del pastor: el error grave se explica por el mate', () => {
    const r = judge({
      move: play('1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6'),
      before: ev({ cp: -20, pv: ['g7g6'] }, { cp: 10, pv: ['d8e7'] }),
      after: ev({ mate: 1, pv: ['h5f7'] }),
    })
    expect(r.cls).toBe('blunder')
    expect(r.text).toContain('Permite mate a la siguiente con [[Qxf7#|w]]')
    expect(r.text).toContain('Lo mejor era [[g6|b]]')
  })
  it('pieza regalada', () => {
    const r = judge({
      move: play('1. e4 e5 2. Nf3 Nc6 3. Nxe5'),
      before: ev({ cp: 30, pv: ['f1b5'] }, { cp: 25, pv: ['f1c4'] }),
      after: ev({ cp: -280, pv: ['c6e5', 'd2d4', 'e5g6', 'b1c3'] }),
    })
    expect(r.cls).toBe('blunder')
    expect(r.text).toMatch(/\[\[Nxe5\|b\]\] gana/)
  })
  it('brillante, genial, forzada y libro', () => {
    const legal = play('1. e4 e5 2. Nf3 d6 3. Bc4 Bg4 4. Nc3 g6 5. Nxe5')
    expect(judge({ move: legal, before: ev({ cp: 300, pv: ['f3e5'] }, { cp: 60, pv: ['h2h3'] }), after: ev({ cp: 300, pv: ['d6e5', 'd1g4'] }) }).cls).toBe('brilliant')
    const quiet = play('1. e4 e5 2. Nf3')
    expect(judge({ move: quiet, before: ev({ cp: 50, pv: ['g1f3'] }, { cp: -200, pv: ['a2a3'] }), after: ev({ cp: 50, pv: ['b8c6'] }) }).cls).toBe('great')
    expect(judge({ move: quiet, before: ev({ cp: 50, pv: ['g1f3'] }), after: ev({ cp: 50, pv: ['b8c6'] }), inBook: true }).cls).toBe('book')
    const only = play('[SetUp "1"]\n[FEN "7k/8/8/8/8/8/6q1/7K w - - 0 1"]\n\n1. Kxg2 *')
    expect(judge({ move: only, before: ev({ cp: 0, pv: ['h1g2'] }), after: terminalEval(only.fenAfter)! }).cls).toBe('forced')
  })
  it('ocasión perdida tras un error del rival', () => {
    const move = play('1. e4 e5 2. Nf3')
    const previous = { move: play('1. e4 e5'), cls: 'blunder' as const }
    expect(judge({ move, previous, before: ev({ cp: 500, pv: ['d2d4'] }), after: ev({ cp: 20, pv: ['b8c6'] }) }).cls).toBe('miss')
  })
})
