import { useEffect, useRef, useState } from 'react'
import type { Game, Review } from './types'
import { Engine, workerCount } from './engine'
import { parsePgn } from './game'
import { loadOpenings } from './openings'
import { buildReview, evaluateGame } from './review'
import { LEVELS, loadSettings, saveReview, saveSettings, type Saved, type Settings } from './store'
import { Home } from './Home'
import { ReviewScreen } from './ReviewScreen'
import { Board } from './Board'
import { Coach } from './ui'

type Screen =
  | { name: 'home' }
  | { name: 'working'; game: Game; done: number; total: number }
  | { name: 'review'; game: Game; review: Review }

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
const initialShared = takeShared()
addEventListener('hashchange', () => { if (location.hash.startsWith('#text=')) location.reload() })

export function App() {
  const [settings, setSettings] = useState<Settings>(loadSettings)
  const [screen, setScreen] = useState<Screen>({ name: 'home' })
  const [shared, setShared] = useState(initialShared)
  const [error, setError] = useState('')
  const job = useRef<AbortController | null>(null)
  const engine = useRef<Engine | null>(null)

  const change = (s: Settings) => { setSettings(s); saveSettings(s) }

  const start = async (pgn: string) => {
    let engines: Engine[] = []
    const ctl = new AbortController()
    job.current?.abort()
    job.current = ctl
    setShared('')
    setError('')
    let lock: WakeLockSentinel | undefined
    try {
      const game = parsePgn(pgn)
      setScreen({ name: 'working', game, done: 0, total: game.moves.length + 1 })
      navigator.wakeLock?.request('screen').then((l) => { if (ctl.signal.aborted) void l.release(); else lock = l }, () => {})
      const names = loadOpenings().catch(() => null)
      engines = Array.from({ length: Math.min(workerCount(), game.moves.length + 1) }, () => new Engine())
      ctl.signal.addEventListener('abort', () => engines.forEach((e) => e.dispose()))
      const evals = await evaluateGame(game, engines, {
        nodes: LEVELS[settings.level].nodes, signal: ctl.signal,
        onProgress: (done, total) => setScreen({ name: 'working', game, done, total }),
      })
      const review = buildReview(game, evals, await names)
      saveReview({
        pgn, level: settings.level, at: Date.now(), evals,
        white: game.headers.White ?? 'Blancas', black: game.headers.Black ?? 'Negras', result: game.headers.Result ?? '*',
        accuracy: [review.white.accuracy, review.black.accuracy],
      })
      setScreen({ name: 'review', game, review })
    } catch (e) {
      if (ctl.signal.aborted) return
      setError((e as Error).message)
      setScreen({ name: 'home' })
    } finally {
      engines.forEach((e) => e.dispose())
      void lock?.release()
    }
  }

  const reopen = async (s: Saved) => {
    const game = parsePgn(s.pgn)
    setScreen({ name: 'review', game, review: buildReview(game, s.evals, await loadOpenings().catch(() => null)) })
  }

  const exit = () => {
    job.current?.abort()
    engine.current?.dispose()
    engine.current = null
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
    const { game, done, total } = screen
    return (
      <main className="working">
        <Board fen={game.moves[Math.max(0, Math.min(done, total - 1) - 1)].fenAfter} flipped={game.headers.Black?.toLowerCase() === settings.user.toLowerCase()} />
        <div className="coach-line"><Coach /><p className="bubble" role="status">Estoy mirando la partida: {done} de {total} posiciones.</p></div>
        <progress value={done} max={total} />
        <button className="ghost" onClick={back}>Cancelar</button>
      </main>
    )
  }
  return (
    <ReviewScreen game={screen.game} review={screen.review} settings={settings} onSettings={change} onExit={back}
      engine={() => (engine.current ??= new Engine())} />
  )
}
