import { useEffect, useRef, useState } from 'react'
import type { Game, PosEval, Review } from './types'
import { buildsFor, EnginePool, type EngineBuild, type EngineKind } from './engine'
import { isolate, takePending } from './isolate'
import { parsePgn } from './game'
import { loadOpenings } from './openings'
import { buildReview, evaluateGame } from './review'
import { crashedLastTime, LEVELS, loadSettings, markHeavy, saveReview, saveSettings, type Level, type Saved, type Settings } from './store'
import { Home } from './Home'
import { progressText, ReviewScreen, type Progress } from './ReviewScreen'
import { Board } from './Board'
import { Coach } from './ui'

type Screen =
  | { name: 'home' }
  | { name: 'working'; game: Game; progress: Progress }
  | { name: 'review'; game: Game; result: Result }

interface Result { review: Review; level: Level; engine: EngineKind }

/** Lo que llega desde el menú Compartir de Android o desde el atajo del iPhone. */
function takeShared(): string {
  // El atajo usa «#text=»: así la partida no viaja a ningún servidor ni hay límite de longitud.
  const q = new URLSearchParams(location.hash.startsWith('#text=') ? '' : location.search)
  const hash = location.hash.startsWith('#text=') ? safeDecode(location.hash.slice(6)) : ''
  const shared = [hash, ...['title', 'text', 'url'].map((k) => q.get(k))].filter(Boolean).join('\n')
  if (location.search || location.hash) history.replaceState(null, '', location.pathname)
  return shared
}
function safeDecode(s: string) {
  try { return decodeURIComponent(s) } catch { return s }
}
const initialShared = takeShared() || takePending()
addEventListener('hashchange', () => { if (location.hash.startsWith('#text=')) location.reload() })

/** Si la última vez el motor completo tumbó la página, en este dispositivo se pasa al ligero. */
function startingSettings(): [Settings, string] {
  const s = loadSettings()
  if (!crashedLastTime()) return [s, '']
  markHeavy(false)
  if (s.engine !== 'full') return [s, '']
  const safe: Settings = { ...s, engine: 'lite' }
  saveSettings(safe)
  return [safe, 'La página se cerró mientras usaba el Stockfish completo, seguramente por falta de memoria. He puesto el ligero; puedes volver a probar el completo en «Análisis».']
}
const [initialSettings, initialError] = startingSettings()
for (const type of ['pagehide', 'visibilitychange']) {
  addEventListener(type, () => { if (type === 'pagehide' || document.hidden) markHeavy(false) }, true)
}

const pool = new EnginePool()

export function App() {
  const [settings, setSettings] = useState<Settings>(initialSettings)
  const [screen, setScreen] = useState<Screen>({ name: 'home' })
  const [shared, setShared] = useState(initialShared)
  const [error, setError] = useState(initialError)
  const [notice, setNotice] = useState('')
  const [redo, setRedo] = useState<{ level: Level; progress: Progress } | null>(null)
  const job = useRef<AbortController | null>(null)
  /** Resultados de la partida abierta, para volver a un nivel ya calculado al instante. */
  const results = useRef(new Map<string, Result>())

  const change = (s: Settings) => { setSettings(s); saveSettings(s) }

  /** Analiza con el motor elegido y, si el completo no arranca o falla, con el ligero. */
  const analyse = async (game: Game, level: Level, onProgress: (p: Progress) => void): Promise<Result> => {
    job.current?.abort()
    const ctl = new AbortController()
    job.current = ctl
    const { signal } = ctl
    const aborted = new Promise<never>((_, reject) => signal.addEventListener('abort', () => { pool.stop(); reject(signal.reason) }))
    aborted.catch(() => {})
    let lock: WakeLockSentinel | undefined
    navigator.wakeLock?.request('screen').then((l) => { if (signal.aborted) void l.release(); else lock = l }, () => {})
    const run = async (build: EngineBuild): Promise<PosEval[]> => {
      markHeavy(build !== 'lite')
      const engines = await Promise.race([aborted, pool.open(build, game.moves.length + 1, (done, total) => {
        if (!signal.aborted) onProgress({ phase: 'download', done, total })
      })])
      onProgress({ phase: 'analysis', done: 0, total: game.moves.length + 1 })
      return Promise.race([aborted, evaluateGame(game, engines, {
        nodes: LEVELS[level].nodes, signal,
        onProgress: (done, total) => onProgress({ phase: 'analysis', done, total }),
      })])
    }
    try {
      const names = loadOpenings().catch(() => null)
      let engine = settings.engine
      let evals: PosEval[] | undefined
      for (const build of buildsFor(engine)) {
        try {
          evals = await run(build)
          break
        } catch (e) {
          if (signal.aborted || engine === 'lite') throw e
          pool.close()
        }
      }
      if (!evals) {
        engine = 'lite'
        setNotice('El Stockfish completo no ha podido arrancar, así que he usado el ligero.')
        evals = await run('lite')
      }
      const review = buildReview(game, evals, await names)
      signal.throwIfAborted()
      const result = { review, level, engine }
      results.current.set(`${level} ${engine}`, result)
      saveReview({
        pgn: game.pgn, level, engine, at: Date.now(), evals,
        white: game.headers.White ?? 'Blancas', black: game.headers.Black ?? 'Negras', result: game.headers.Result ?? '*',
        accuracy: [review.white.accuracy, review.black.accuracy],
      })
      return result
    } finally {
      // Si ya hay otro análisis en marcha, los motores y la marca son suyos.
      if (job.current === ctl) {
        job.current = null
        markHeavy(false)
        pool.rest()
      }
      void lock?.release()
    }
  }

  const start = async (pgn: string) => {
    setShared('')
    setError('')
    setNotice('')
    results.current.clear()
    let mine: AbortController | null = null
    try {
      const game = parsePgn(pgn)
      setScreen({ name: 'working', game, progress: { phase: 'analysis', done: 0, total: game.moves.length + 1 } })
      if (settings.engine === 'full' && await isolate(pgn)) return
      const work = analyse(game, settings.level, (progress) => setScreen({ name: 'working', game, progress }))
      mine = job.current
      setScreen({ name: 'review', game, result: await work })
    } catch (e) {
      if (mine?.signal.aborted) return
      setError((e as Error).message)
      setScreen({ name: 'home' })
    }
  }

  /** Cambia el nivel desde la revisión: la anterior sigue a la vista hasta que esté la nueva. */
  const reanalyse = async (game: Game, current: Result, level: Level) => {
    change({ ...settings, level })
    const known = results.current.get(`${level} ${settings.engine}`)
    if (known) {
      job.current?.abort()
      setRedo(null)
      setScreen({ name: 'review', game, result: known })
      return
    }
    setNotice('')
    const work = analyse(game, level, (progress) => setRedo({ level, progress }))
    const mine = job.current
    try {
      setScreen({ name: 'review', game, result: await work })
      setRedo(null)
    } catch (e) {
      if (mine?.signal.aborted) return
      setRedo(null)
      setNotice((e as Error).message)
      change({ ...settings, level: current.level })
    }
  }
  const cancelRedo = (current: Result) => {
    job.current?.abort()
    setRedo(null)
    change({ ...settings, level: current.level })
  }

  const reopen = async (s: Saved) => {
    const game = parsePgn(s.pgn)
    const result: Result = {
      review: buildReview(game, s.evals, await loadOpenings().catch(() => null)), level: s.level, engine: s.engine ?? 'lite',
    }
    setNotice('')
    results.current = new Map([[`${result.level} ${result.engine}`, result]])
    setScreen({ name: 'review', game, result })
  }

  const exit = () => {
    job.current?.abort()
    pool.close()
    setRedo(null)
    setScreen({ name: 'home' })
  }

  // El botón o gesto de «atrás» vuelve al inicio en vez de salir de la aplicación.
  const away = screen.name !== 'home'
  useEffect(() => {
    if (!away) return
    history.pushState({ inside: true }, '')
    addEventListener('popstate', exit)
    return () => removeEventListener('popstate', exit)
  }, [away])
  const back = () => history.back()

  if (screen.name === 'home') {
    return <Home settings={settings} onSettings={change} onPgn={(p) => void start(p)} onSaved={(s) => void reopen(s)} shared={shared} error={error} />
  }
  if (screen.name === 'working') {
    const { game, progress } = screen
    const { done, total } = progress
    const seen = progress.phase === 'analysis' ? Math.max(0, Math.min(done, total - 1) - 1) : 0
    return (
      <main className="working">
        <Board fen={game.moves[seen].fenAfter} flipped={game.headers.Black?.toLowerCase() === settings.user.toLowerCase()} />
        <div className="coach-line"><Coach /><p className="bubble" role="status">{progressText(progress)}</p></div>
        <progress value={done} max={total} />
        <button className="ghost" onClick={back}>Cancelar</button>
      </main>
    )
  }
  const { game, result } = screen
  return (
    <ReviewScreen game={game} review={result.review} level={result.level} engine={result.engine} settings={settings}
      redo={redo} notice={notice} onSettings={change} onExit={back}
      onLevel={(l) => void reanalyse(game, result, l)} onCancel={() => cancelRedo(result)}
      search={async (ucis) => {
        const engine = await pool.one(result.engine)
        return engine.search(game.startFen, ucis, { nodes: LEVELS[result.level].nodes })
      }} />
  )
}
