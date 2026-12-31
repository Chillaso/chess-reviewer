import { useEffect, useRef, useState } from 'react'
import { archives, currentMonth, findByLink, lichessPgn, monthGames, parseShared, type RemoteGame } from './chesscom'
import { splitPgn } from './game'
import { LevelPicker } from './Options'
import { loadSaved, type Saved, type Settings } from './store'
import { Coach, Icon } from './ui'

interface Props {
  settings: Settings
  onSettings: (s: Settings) => void
  onPgn: (pgn: string) => void
  onSaved: (s: Saved) => void
  shared: string
  error: string
}

const TIME: Record<string, string> = { bullet: 'Bala', blitz: 'Blitz', rapid: 'Rápida', daily: 'Diaria' }
const DRAWS = ['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient']
const FIRST = 5
const MORE = 10
const RETRY = 30_000
const RETRIES = 10

export function Home({ settings, onSettings, onPgn, onSaved, shared, error }: Props) {
  const [user, setUser] = useState(settings.user)
  const [months, setMonths] = useState<string[]>([])
  const [games, setGames] = useState<RemoteGame[] | null>(null)
  const [shown, setShown] = useState(FIRST)
  const [text, setText] = useState('')
  const [several, setSeveral] = useState<string[]>([])
  const [busy, setBusy] = useState('')
  const [problem, setProblem] = useState(error)
  const [dropping, setDropping] = useState(false)
  const [saved] = useState(loadSaved)
  const file = useRef<HTMLInputElement>(null)
  const request = useRef(0)
  // Última consulta: cuándo fue, cuántas partidas nuevas trajo y cuántas veces más se mira sola.
  const [check, setCheck] = useState<{ at: number; fresh: number | null; left: number } | null>(null)

  const attempt = async (label: string, fn: () => Promise<void>) => {
    setBusy(label)
    setProblem('')
    try { await fn() } catch (e) { setProblem((e as Error).message) } finally { setBusy('') }
  }

  const loadGames = (name: string) => attempt('games', async () => {
    const id = ++request.current
    const rest = await archives(name)
    const same = games && name.toLowerCase() === settings.user.toLowerCase()
    // Al actualizar no se pliega lo que ya estaba abierto.
    const want = same ? shown : FIRST
    const list: RemoteGame[] = []
    while (rest.length && list.length < want) list.push(...await monthGames(rest.shift()!))
    if (id !== request.current) return
    const fresh = same ? countNew(list, games) : null
    setMonths(rest)
    setGames(list)
    setShown(want)
    // Solo se sigue mirando si se ha pedido actualizar y no había nada nuevo.
    setCheck({ at: Date.now(), fresh, left: fresh === 0 ? RETRIES : 0 })
    onSettings({ ...settings, user: name })
  })
  // Mira solo el mes en curso y añade lo nuevo, sin mover el resto de la lista.
  const peek = async (left: number) => {
    const id = request.current
    let month: RemoteGame[] | null = null
    try { month = await monthGames(currentMonth(settings.user)) } catch { /* se vuelve a intentar */ }
    if (id !== request.current || !games) return
    // Si falla, la hora sigue siendo la de la última respuesta buena.
    if (!month) { setCheck((c) => c && { ...c, left }); return }
    const have = new Set(games.map((g) => g.url))
    const added = month.filter((g) => !have.has(g.url))
    if (added.length) setGames((g) => [...added, ...(g ?? [])])
    setCheck({ at: Date.now(), fresh: added.length, left: added.length ? 0 : left })
  }
  const latest = useRef(peek)
  latest.current = peek
  useEffect(() => {
    if (!check?.left) return
    const t = setTimeout(() => { void latest.current(document.hidden ? check.left : check.left - 1) }, RETRY)
    return () => clearTimeout(t)
  }, [check])
  // Al volver de la aplicación de chess.com se mira otra vez.
  const checkedAt = check?.at ?? 0
  useEffect(() => {
    const back = () => { if (!document.hidden && checkedAt && Date.now() - checkedAt > 10_000) void latest.current(RETRIES) }
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [checkedAt])

  const more = () => attempt('games', async () => {
    const id = request.current
    const want = shown + MORE
    const rest = [...months]
    const older: RemoteGame[] = []
    // Si no bastan las descargadas, sigue con los meses anteriores.
    while (rest.length && (games?.length ?? 0) + older.length < want) older.push(...await monthGames(rest.shift()!))
    if (id !== request.current) return
    if (older.length) setGames((g) => [...(g ?? []), ...older])
    setMonths(rest)
    setShown(want)
  })

  const open = (raw: string) => attempt('open', async () => {
    const s = parseShared(raw)
    if (s.kind === 'pgn') {
      if (s.games.length > 1) setSeveral(s.games)
      else onPgn(s.games[0])
    } else if (s.kind === 'chesscom') {
      onPgn(await findByLink(s.id, [...new Set([...s.names, settings.user].filter(Boolean))]))
    } else if (s.kind === 'lichess') onPgn(await lichessPgn(s.id))
    else throw new Error('No reconozco una partida en ese texto. Pega el PGN o el enlace que comparte chess.com.')
  })

  const paste = async () => {
    let clip = ''
    try { clip = await navigator.clipboard.readText() } catch {
      setProblem('El navegador no deja leer el portapapeles. Mantén pulsado el recuadro de abajo y elige Pegar.')
      return
    }
    setText(clip)
    if (clip.trim()) void open(clip)
    else setProblem('El portapapeles está vacío.')
  }
  const readFile = async (f?: File) => { if (f) void open(await f.text()) }

  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    if (shared) { setText(shared); void open(shared) }
    else if (settings.user) void loadGames(settings.user)
  }, [])

  return (
    <main className={`home${dropping ? ' dropping' : ''}`}
      onDragOver={(e) => { e.preventDefault(); setDropping(true) }}
      onDragLeave={(e) => { if (e.currentTarget === e.target) setDropping(false) }}
      onDrop={(e) => { e.preventDefault(); setDropping(false); void readFile(e.dataTransfer.files[0]) }}>
      <header className="hero">
        <Coach size={64} />
        <div>
          <h1>Repaso</h1>
          <p>Elige una partida y la vemos jugada a jugada.</p>
        </div>
      </header>

      {problem && <p className="problem" role="alert">{problem}</p>}
      {busy === 'open' && <p className="notice" role="status">Buscando la partida…</p>}

      <section className="card">
        <h2>Tus partidas de chess.com</h2>
        <form className="row" onSubmit={(e) => { e.preventDefault(); (document.activeElement as HTMLElement)?.blur(); if (user.trim()) void loadGames(user.trim()) }}>
          <input value={user} onChange={(e) => setUser(e.target.value)} placeholder="Tu usuario" aria-label="Usuario de chess.com"
            autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="search" />
          <button className="primary" disabled={!user.trim() || busy === 'games'}>{busy === 'games' && games ? 'Mirando…' : games ? 'Actualizar' : 'Ver partidas'}</button>
        </form>
        {busy === 'games' && !games && <p className="muted">Cargando partidas…</p>}
        {games && check && (
          <div className="checked" role="status">
            <p>
              <b>{!check.fresh ? (check.fresh === 0 ? 'Sin partidas nuevas' : 'Al día') : check.fresh === 1 ? '1 partida nueva' : `${check.fresh} partidas nuevas`}</b>
              {' · '}{clock(check.at)}
            </p>
            {check.fresh === 0 && <>
              <p>chess.com puede tardar unos minutos en publicar una partida recién acabada.{check.left > 0 && ' Sigo mirando y aparecerá aquí sola.'} Si no quieres esperar, copia allí su PGN y pégalo.</p>
              <button className="ghost" type="button" onClick={paste}><Icon name="paste" /> Pegar el PGN</button>
            </>}
          </div>
        )}
        {games && (
          <ul className="games">
            {games.slice(0, shown).map((g) => <li key={g.url}><GameRow game={g} user={settings.user} onClick={() => onPgn(g.pgn)} /></li>)}
            {!games.length && <li className="muted">No hay partidas públicas.</li>}
          </ul>
        )}
        {games && (shown < games.length || months.length > 0) && (
          <button className="ghost wide" onClick={() => void more()} disabled={busy === 'games'}>{busy === 'games' ? 'Cargando…' : 'Ver más'}</button>
        )}
      </section>

      <div className="stack">
        <section className="card">
          <h2>Pegar o abrir</h2>
          <div className="row">
            <button className="primary grow" onClick={paste}><Icon name="paste" /> Pegar partida</button>
            <button className="ghost" onClick={() => file.current?.click()}><Icon name="file" /> Archivo</button>
            <input ref={file} type="file" accept=".pgn,.txt,text/plain,application/x-chess-pgn" hidden
              onChange={(e) => { void readFile(e.target.files?.[0]); e.target.value = '' }} />
          </div>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} aria-label="PGN o enlace de la partida"
            placeholder="PGN, o el enlace que comparte chess.com" spellCheck={false} />
          {text.trim() && <button className="primary wide" disabled={!!busy} onClick={() => void open(text)}>Revisar</button>}
          {several.length > 0 && (
            <ul className="games">
              {several.slice(0, 100).map((pgn, i) => {
                const h = (k: string) => new RegExp(`\\[${k} "([^"]*)"`).exec(pgn)?.[1] ?? '?'
                return <li key={i}><button className="game" onClick={() => onPgn(splitPgn(pgn)[0])}><span className="names">{h('White')} – {h('Black')}</span><span className="muted">{h('Result')}</span></button></li>
              })}
            </ul>
          )}
        </section>

        {saved.length > 0 && (
          <section className="card">
            <h2>Ya revisadas</h2>
            <ul className="games">
              {saved.slice(0, 6).map((s) => (
                <li key={s.at}>
                  <button className="game" onClick={() => onSaved(s)}>
                    <span className="names">{s.white} – {s.black}</span>
                    <span className="muted">{s.accuracy.map((a) => a.toFixed(0)).join(' / ')} %</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="card">
          <h2>Análisis</h2>
          <LevelPicker value={settings.level} onPick={(level) => onSettings({ ...settings, level })} />
          <p className="muted">Más profundo es más preciso y más lento. También puedes cambiarlo durante la revisión.</p>
          <div className="segments two" role="radiogroup" aria-label="Motor">
            <button role="radio" aria-checked={settings.engine === 'full'} onClick={() => onSettings({ ...settings, engine: 'full' })}>Stockfish completo</button>
            <button role="radio" aria-checked={settings.engine === 'lite'} onClick={() => onSettings({ ...settings, engine: 'lite' })}>Ligero</button>
          </div>
          <p className="muted">El completo es el más fuerte y descarga 99 MB la primera vez. El ligero, 2 MB. Todo se calcula en tu dispositivo.</p>
        </section>

        <Help />
      </div>
      <footer className="legal">
        No tiene relación con chess.com. Motor <a href="./engine/Copying.txt">Stockfish 19 (GPLv3)</a>, <a href="https://github.com/nmrugg/stockfish.js">código</a>.
        {' '}Piezas de Colin M.L. Burnett (GPLv2+). Aperturas de lichess (CC0).
      </footer>
    </main>
  )
}

const clock = (ms: number) => new Date(ms).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })
/** Las de hoy llevan la hora, para reconocer la que se acaba de jugar. */
const ended = (ms: number) => new Date(ms).toDateString() === new Date().toDateString()
  ? `hoy ${clock(ms)}` : new Date(ms).toLocaleDateString('es', { day: 'numeric', month: 'short' })
const countNew = (list: RemoteGame[], before: RemoteGame[]) => {
  const have = new Set(before.map((g) => g.url))
  const last = before[0]?.endTime ?? 0
  return list.filter((g) => !have.has(g.url) && g.endTime >= last).length
}

function GameRow({ game, user, onClick }: { game: RemoteGame; user: string; onClick: () => void }) {
  const me = game.black.name.toLowerCase() === user.toLowerCase() ? 'black' : 'white'
  const rival = me === 'white' ? game.black : game.white
  const res = game[me].result
  const outcome = res === 'win' ? 'win' : DRAWS.includes(res) ? 'draw' : 'loss'
  const label = { win: 'Ganada', draw: 'Tablas', loss: 'Perdida' }[outcome]
  return (
    <button className="game" onClick={onClick}>
      <span className={`side ${me}`} aria-label={me === 'white' ? 'Con blancas' : 'Con negras'} />
      <span className="names">{rival.name} <small>{rival.rating}</small></span>
      <span className="when">{TIME[game.timeClass] ?? game.timeClass} · {ended(game.endTime * 1000)}</span>
      <span className={`outcome ${outcome}`}>{label}</span>
    </button>
  )
}

function Help() {
  const address = `${location.origin}${location.pathname}#text=`
  const [copied, setCopied] = useState(false)
  const standalone = matchMedia('(display-mode: standalone)').matches
  return (
    <section className="card help">
      <h2>Desde el móvil</h2>
      <details>
        <summary>Copiar y pegar</summary>
        <p>En la aplicación de chess.com abre la partida, entra en Compartir y copia el PGN o el enlace. Después toca aquí «Pegar partida».</p>
      </details>
      <details>
        <summary>iPhone: añadirlo al menú Compartir</summary>
        <p>El iPhone no deja que una web aparezca en ese menú, pero un atajo sí. Se crea una vez:</p>
        <ol>
          <li>Abre la aplicación Atajos, crea uno nuevo y llámalo «Repasar».</li>
          <li>En sus detalles activa «Mostrar en hoja para compartir».</li>
          <li>Añade la acción «Codificar URL» con la «Entrada del atajo».</li>
          <li>Añade «Abrir URL» con esta dirección y, pegado detrás, el «Texto codificado de URL»:
            <button className="copy" onClick={() => { void navigator.clipboard.writeText(address).then(() => setCopied(true)) }}>
              <code>{address}</code><span>{copied ? 'Copiada' : 'Copiar'}</span>
            </button>
          </li>
        </ol>
        <p>En chess.com: Compartir, y luego «Repasar». Se abre en Safari.</p>
      </details>
      <details>
        <summary>Android: compartir directamente</summary>
        <p>Instala la aplicación desde el menú de Chrome y «Repaso» aparecerá en Compartir.</p>
      </details>
      {!standalone && (
        <details>
          <summary>Instalarla como aplicación</summary>
          <p>En iPhone o iPad: Safari, Compartir, «Añadir a pantalla de inicio». En ordenador o Android: el icono de instalar del navegador.</p>
        </details>
      )}
    </section>
  )
}
