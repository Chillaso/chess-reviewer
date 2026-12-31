import type { Line, PosEval } from './types'
import { winPct } from './scoring'
import files from './engine-files.json'

/** `full`: Stockfish 19 con la red grande (99 MB). `lite`: la red pequeña (2 MB), más floja. */
export type EngineKind = 'full' | 'lite'
export const ENGINE_NAME: Record<EngineKind, string> = { full: 'Stockfish 19 completo', lite: 'Stockfish 19 ligero' }

/**
 * El completo tiene dos versiones igual de fuertes. `threads` reparte cada búsqueda entre varios
 * hilos con una sola copia en memoria, pero exige una página aislada (ver `isolate`).
 */
export type EngineBuild = 'threads' | 'single' | 'lite'
export const buildsFor = (kind: EngineKind): EngineBuild[] =>
  kind === 'lite' ? ['lite'] : self.crossOriginIsolated ? ['threads', 'single'] : ['single']

const url = (path: string) => new URL(path, document.baseURI).href
const loaded = new Map<EngineBuild, Promise<WebAssembly.Module>>()

/** Descarga (solo la primera vez) y compila el motor. */
function loadModule(build: EngineBuild, onProgress: (loaded: number, total: number) => void): Promise<WebAssembly.Module> {
  const { parts, bytes } = files[build]
  const stream = () => {
    let i = 0
    let done = 0
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
    return new ReadableStream<Uint8Array>({
      async pull(ctl) {
        for (;;) {
          if (!reader) {
            if (i === parts.length) { ctl.close(); return }
            const res = await fetch(url(`engine/${parts[i++]}`))
            if (!res.ok || !res.body) throw new Error(`No se pudo descargar el motor (${res.status})`)
            reader = res.body.getReader()
          }
          const chunk = await reader.read()
          if (chunk.done) { reader = undefined; continue }
          done += chunk.value.byteLength
          onProgress(done, bytes)
          ctl.enqueue(chunk.value)
          return
        }
      },
    })
  }
  const response = () => new Response(stream(), { headers: { 'Content-Type': 'application/wasm' } })
  let job = loaded.get(build)
  if (!job) {
    job = WebAssembly.compileStreaming(response())
      .catch(async () => WebAssembly.compile(await response().arrayBuffer()))
    loaded.set(build, job)
    job.catch(() => loaded.delete(build))
  }
  return job
}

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
  private readonly threaded: boolean

  constructor(build: EngineBuild, module: WebAssembly.Module) {
    this.threaded = build === 'threads'
    this.worker = new Worker(url('engine-host.js'))
    this.failed = new Promise((_, reject) => { this.fail = reject })
    this.failed.catch(() => {})
    this.worker.onerror = (e) => this.fail(new Error(e.message || 'No se pudo cargar el motor de análisis'))
    this.worker.onmessage = (e) => {
      for (const l of String(e.data).split('\n')) this.listener?.(l)
    }
    this.worker.postMessage({ module, script: url(`engine/${files[build].script}`) })
    this.queue = this.handshake(build)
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

  /** Se resuelve cuando el motor ha arrancado de verdad. */
  get ready() { return this.queue }

  private async handshake(build: EngineBuild) {
    const ok = this.waitFor('uciok')
    this.send('uci')
    await ok
    if (build === 'threads') this.send(`setoption name Threads value ${threadCount()}`)
    this.send(`setoption name Hash value ${build === 'threads' ? 64 : 16}`)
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
      // Con varios hilos no lo garantiza y además cuesta más que la propia búsqueda.
      if (!this.threaded) this.send('ucinewgame')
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

const cores = () => navigator.hardwareConcurrency || 2
const isTouch = () => matchMedia('(pointer: coarse)').matches
const threadCount = () => Math.max(1, Math.min(cores() - 1, isTouch() ? 4 : 8))

/**
 * Cuántos motores usar a la vez. Cada copia del completo ocupa unos 320 MB: en móvil y tablet
 * se usa una, porque Safari cierra las páginas que piden demasiada memoria.
 */
function engineCount(build: EngineBuild): number {
  if (build === 'threads') return 1
  const memory = (navigator as { deviceMemory?: number }).deviceMemory ?? 8
  const limit = build === 'lite' ? (isTouch() ? 3 : 6) : isTouch() || memory <= 4 ? 1 : 4
  return Math.max(1, Math.min(cores() - 1, limit))
}

/** Los motores en marcha. Al terminar un análisis queda uno, para las jugadas que se prueban. */
export class EnginePool {
  private engines: Engine[] = []
  private build: EngineBuild | null = null

  async open(build: EngineBuild, positions: number, onProgress: (loaded: number, total: number) => void): Promise<Engine[]> {
    const module = await loadModule(build, onProgress)
    if (this.build !== build) this.close()
    this.build = build
    const count = Math.min(engineCount(build), positions)
    while (this.engines.length < count) this.engines.push(new Engine(build, module))
    try {
      await withTimeout(Promise.all(this.engines.map((e) => e.ready)), 30_000)
    } catch (e) {
      this.close()
      throw e
    }
    return this.engines.slice(0, count)
  }

  /** Un motor para una consulta suelta: el que haya en marcha o el primero que arranque. */
  async one(kind: EngineKind): Promise<Engine> {
    let error: unknown
    for (const build of this.build ? [this.build] : [...new Set([...buildsFor(kind), 'lite' as const])]) {
      try { return (await this.open(build, 1, () => {}))[0] } catch (e) { error = e }
    }
    throw error
  }

  stop() { this.engines.forEach((e) => e.stop()) }
  rest() { this.engines.splice(1).forEach((e) => e.dispose()) }
  close() {
    this.engines.splice(0).forEach((e) => e.dispose())
    this.build = null
  }
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<never>((_, reject) => setTimeout(() => reject(new Error('El motor no arranca')), ms))])
}
