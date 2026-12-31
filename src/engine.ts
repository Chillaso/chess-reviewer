import type { Line, PosEval } from './types'
import { winPct } from './scoring'

const engineUrl = () => new URL('engine/stockfish-19-lite-single.js', document.baseURI).href

export interface SearchOptions {
  nodes: number
  multipv?: number
  onInfo?: (lines: Line[], depth: number) => void
}

/** Un Stockfish de un solo hilo dentro de un Web Worker. Atiende las búsquedas en orden. */
export class Engine {
  private worker: Worker
  private listener: ((line: string) => void) | null = null
  private queue: Promise<unknown>
  private fail!: (e: Error) => void
  private readonly failed: Promise<never>
  private multipv = 0

  constructor() {
    this.worker = new Worker(engineUrl())
    this.failed = new Promise((_, reject) => { this.fail = reject })
    this.failed.catch(() => {})
    this.worker.onerror = (e) => this.fail(new Error(e.message || 'No se pudo cargar el motor de análisis'))
    this.worker.onmessage = (e) => {
      for (const l of String(e.data).split('\n')) this.listener?.(l)
    }
    this.queue = this.handshake()
    this.queue.catch(() => {})
  }

  private send(cmd: string) { this.worker.postMessage(cmd) }

  private waitFor(token: string, onLine?: (l: string) => void): Promise<string> {
    const p = new Promise<string>((resolve) => {
      this.listener = (l) => {
        if (l.startsWith(token)) { this.listener = null; resolve(l) } else onLine?.(l)
      }
    })
    return Promise.race([p, this.failed])
  }

  private async handshake() {
    const ok = this.waitFor('uciok')
    this.send('uci')
    await ok
    this.send('setoption name Hash value 16')
    const ready = this.waitFor('readyok')
    this.send('isready')
    await ready
  }

  /** Analiza la posición a la que se llega desde `startFen` con `moves` (así ve las repeticiones). */
  search(startFen: string, moves: string[], opts: SearchOptions): Promise<PosEval> {
    const run = async () => {
      const multipv = opts.multipv ?? 2
      if (multipv !== this.multipv) {
        this.send(`setoption name MultiPV value ${multipv}`)
        this.multipv = multipv
      }
      const whiteStarts = startFen.split(' ')[1] === 'w'
      const sign = (moves.length % 2 === 0) === whiteStarts ? 1 : -1
      const lines: Line[] = []
      const done = this.waitFor('bestmove', (l) => {
        const parsed = parseInfo(l, sign)
        if (!parsed) return
        lines[parsed.index] = parsed.line
        if (opts.onInfo && parsed.index === 0) opts.onInfo([...lines], parsed.depth)
      })
      // Empezar de cero hace que la misma partida dé siempre el mismo resultado.
      this.send('ucinewgame')
      this.send(`position fen ${startFen}${moves.length ? ' moves ' + moves.join(' ') : ''}`)
      this.send(`go nodes ${opts.nodes}`)
      await done
      const clean = lines.filter(Boolean)
      return { lines: clean, win: clean[0] ? winPct(clean[0]) : 50 }
    }
    const result = this.queue.then(run)
    this.queue = result.catch(() => {})
    return result
  }

  stop() { this.send('stop') }

  dispose() {
    this.worker.terminate()
    this.fail(new Error('Motor cerrado'))
  }
}

export function parseInfo(l: string, sign: number): { index: number; depth: number; line: Line } | null {
  if (!l.startsWith('info ') || !l.includes(' pv ') || /(upper|lower)bound/.test(l)) return null
  const score = /score (cp|mate) (-?\d+)/.exec(l)
  if (!score) return null
  const n = Number(score[2]) * sign
  const pv = l.slice(l.indexOf(' pv ') + 4).trim().split(' ').slice(0, 12)
  return {
    index: Number(/multipv (\d+)/.exec(l)?.[1] ?? 1) - 1,
    depth: Number(/depth (\d+)/.exec(l)?.[1] ?? 0),
    line: score[1] === 'cp' ? { cp: n, pv } : { mate: n, pv },
  }
}

/** Cuántos motores usar a la vez: en el móvil pocos, para no agotar memoria ni batería. */
export function workerCount(): number {
  const cores = navigator.hardwareConcurrency || 2
  const touch = matchMedia('(pointer: coarse)').matches
  return Math.max(1, Math.min(cores - 1, touch ? 3 : 6))
}
