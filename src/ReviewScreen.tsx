import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Chess } from 'chess.js'
import type { Color, Game, GameMove, MoveReview, PosEval, Review } from './types'
import { ENGINE_NAME, type EngineKind } from './engine'
import { judge, terminalEval } from './review'
import { describeMove, spoken } from './coach'
import { playUci } from './tactics'
import { Board, type Arrow } from './Board'
import { Graph } from './Graph'
import { Report } from './Report'
import { CLASS_INFO, ClassIcon, Coach, CoachText, Icon, San } from './ui'
import { LEVELS, type Level, type Settings } from './store'
import { BETTER_ARROW, NEXT_ARROW, Options } from './Options'

export interface Progress { phase: 'download' | 'analysis'; done: number; total: number }

export function progressText({ phase, done, total }: Progress): string {
  return phase === 'download'
    ? `Descargando Stockfish, solo la primera vez: ${Math.round(done / 1e6)} de ${Math.round(total / 1e6)} MB.`
    : `Estoy mirando la partida: ${done} de ${total} posiciones.`
}

interface Props {
  game: Game
  review: Review
  /** Con qué se hizo la revisión que se está viendo. */
  level: Level
  engine: EngineKind
  /** Análisis nuevo en marcha, mientras se sigue viendo el anterior. */
  redo: { level: Level; progress: Progress } | null
  notice: string
  onLevel: (l: Level) => void
  onCancel: () => void
  search: (ucis: string[]) => Promise<PosEval>
  settings: Settings
  onSettings: (s: Settings) => void
  onExit: () => void
}

/** Jugadas probadas fuera de la partida, a partir de la posición `base`. */
interface Branch { base: number; ucis: string[]; index: number; mode: 'free' | 'line' | 'retry' }
interface Step { move: GameMove; eval?: PosEval; review?: MoveReview }

const NONE: Record<string, PosEval> = {}

const cp = (e?: PosEval) => {
  const l = e?.lines[0]
  if (e?.terminal === 'mate') return '#'
  if (!l) return e ? '0,0' : '…'
  if (l.mate !== undefined) return `${l.mate < 0 ? '−' : ''}M${Math.abs(l.mate)}`
  return `${l.cp! < 0 ? '−' : '+'}${(Math.abs(l.cp!) / 100).toLocaleString('es', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}`
}
const clock = (s: number) => {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = Math.floor(s % 60)
  return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(sec).padStart(2, '0')}`
}

export function ReviewScreen({ game, review, level, engine, redo, notice, onLevel, onCancel, search, settings, onSettings, onExit }: Props) {
  const { headers, moves } = game
  const me: Color = settings.user && headers.Black?.toLowerCase() === settings.user.toLowerCase() ? 'b' : 'w'
  const [tab, setTab] = useState<'report' | 'moves'>('report')
  const [ply, setPly] = useState(0)
  const [flipped, setFlipped] = useState(me === 'b')
  const [showBest, setShowBest] = useState(false)
  const [branch, setBranch] = useState<Branch | null>(null)
  const [options, setOptions] = useState(false)
  // Lo analizado fuera de la partida solo vale para la revisión (el nivel) con que se hizo.
  const [cache, setCache] = useState<{ review: Review; evals: Record<string, PosEval> }>({ review, evals: {} })
  const found = cache.review === review ? cache.evals : NONE

  const steps = useMemo<Step[]>(() => {
    if (!branch) return []
    const ch = new Chess(branch.base ? moves[branch.base - 1].fenAfter : game.startFen)
    let before: PosEval | undefined = review.evals[branch.base]
    let previous = branch.base ? { move: moves[branch.base - 1], cls: review.moves[branch.base - 1].cls } : undefined
    return branch.ucis.flatMap((uci) => {
      const m = playUci(ch, uci)
      if (!m) return []
      const move: GameMove = {
        san: m.san, uci: m.lan, from: m.from, to: m.to, color: m.color, piece: m.piece, captured: m.captured,
        promotion: m.promotion, fenBefore: m.before, fenAfter: m.after,
      }
      const after: PosEval | undefined = found[m.after] ?? terminalEval(m.after) ?? undefined
      const r = before && after ? judge({ move, before, after, previous }) : undefined
      previous = r && { move, cls: r.cls }
      before = after
      return [{ move, eval: after, review: r }]
    })
  }, [branch, found, game, review])

  const step: Step | undefined = branch
    ? steps[branch.index - 1]
    : ply ? { move: moves[ply - 1], eval: review.evals[ply], review: review.moves[ply - 1] } : undefined
  const basePly = branch ? branch.base : ply
  const fen = step?.move.fenAfter ?? (basePly ? moves[basePly - 1].fenAfter : game.startFen)
  const evaluation = step ? step.eval : review.evals[basePly]
  const lastWin = useRef(50)
  if (evaluation) lastWin.current = evaluation.win
  const win = lastWin.current

  // Las posiciones que no son de la partida se analizan al llegar a ellas, en orden.
  const pending = branch ? steps.slice(0, branch.index).find((s) => !s.eval) : undefined
  const pendingFen = pending?.move.fenAfter
  useEffect(() => {
    if (!pendingFen || !branch) return
    let live = true
    const upto = steps.findIndex((s) => s.move.fenAfter === pendingFen) + 1
    const ucis = [...moves.slice(0, branch.base).map((m) => m.uci), ...branch.ucis.slice(0, upto)]
    search(ucis).then((e) => {
      if (live) setCache((c) => ({ review, evals: { ...(c.review === review ? c.evals : {}), [pendingFen]: e } }))
    }, () => {})
    return () => { live = false }
  }, [pendingFen, review])

  const go = useCallback((target: number) => {
    setBranch(null)
    setShowBest(false)
    setPly(Math.max(0, Math.min(moves.length, target)))
  }, [moves.length])
  const next = () => {
    if (!branch) go(ply + 1)
    else if (branch.index < branch.ucis.length) setBranch({ ...branch, index: branch.index + 1 })
  }
  const prev = () => {
    if (!branch) go(ply - 1)
    else if (branch.index > 0 && !(branch.index === 1 && branch.mode !== 'retry')) setBranch({ ...branch, index: branch.index - 1 })
    else leave()
  }
  /** Vuelve a la jugada de la partida desde la que se salió. */
  const origin = useRef(0)
  const leave = () => { setBranch(null); setShowBest(false); setPly(origin.current) }
  const enter = (b: Branch) => { origin.current = ply; setTab('moves'); setShowBest(false); setBranch(b) }

  const onMove = (uci: string) => {
    if (branch) {
      setBranch({ ...branch, mode: branch.mode === 'line' ? 'free' : branch.mode, ucis: [...branch.ucis.slice(0, branch.index), uci], index: branch.index + 1 })
    } else if (moves[ply]?.uci === uci) { setTab('moves'); go(ply + 1) }
    else enter({ base: ply, ucis: [uci], index: 1, mode: 'free' })
  }

  const keys = useRef({ next, prev, go, leave, branch })
  keys.current = { next, prev, go, leave, branch }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, dialog') || e.metaKey || e.ctrlKey || e.altKey) return
      const k = keys.current
      const act: Record<string, () => void> = {
        ArrowRight: k.next, ArrowLeft: k.prev, Home: () => k.go(0), ArrowUp: () => k.go(0),
        End: () => k.go(moves.length), ArrowDown: () => k.go(moves.length), f: () => setFlipped((v) => !v),
        Escape: () => { if (k.branch) k.leave() },
      }
      if (act[e.key]) { e.preventDefault(); act[e.key]() }
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [moves.length])

  const r = step?.review
  const text = r?.text ?? ''
  useEffect(() => {
    if (!('speechSynthesis' in window)) return
    speechSynthesis.cancel()
    if (!settings.voice || tab !== 'moves' || !step || !r) return
    const u = new SpeechSynthesisUtterance(`${describeMove(step.move)}. ${CLASS_INFO[r.cls].label}. ${spoken(text)}`)
    u.lang = 'es-ES'
    u.voice = speechSynthesis.getVoices().find((v) => v.lang.startsWith('es-ES')) ?? null
    speechSynthesis.speak(u)
    return () => speechSynthesis.cancel()
  }, [settings.voice, fen, text, tab])

  const isBest = !!r && r.bestUci === step!.move.uci
  const wrong = !!r && ['inaccuracy', 'mistake', 'miss', 'blunder'].includes(r.cls)
  // Al reintentar no se dibuja ninguna flecha: sería dar la respuesta.
  const hints = settings.arrows && branch?.mode !== 'retry'
  const arrows: Arrow[] = []
  const nextUci = evaluation?.lines[0]?.pv[0]
  if (hints && settings.arrowNext && nextUci) arrows.push({ from: nextUci.slice(0, 2), to: nextUci.slice(2, 4), color: NEXT_ARROW })
  if (((hints && settings.arrowBetter) || showBest) && r?.bestUci && !isBest && r.cls !== 'forced') {
    arrows.push({ from: r.bestUci.slice(0, 2), to: r.bestUci.slice(2, 4), color: BETTER_ARROW })
  }

  const bestLine = () => {
    const base = ply - 1
    enter({ base, ucis: review.evals[base].lines[0].pv.slice(0, 10), index: 1, mode: 'line' })
  }
  const retry = () => enter({ base: ply - 1, ucis: [], index: 0, mode: 'retry' })

  const player = (c: Color) => {
    const name = headers[c === 'w' ? 'White' : 'Black'] ?? (c === 'w' ? 'Blancas' : 'Negras')
    const elo = headers[c === 'w' ? 'WhiteElo' : 'BlackElo']
    let time: number | undefined
    for (let i = basePly - 1; i >= 0 && time === undefined; i--) if (moves[i].color === c) time = moves[i].clock
    return (
      <div className="player">
        <span className={`side ${c === 'w' ? 'white' : 'black'}`} />
        <span className="names">{name} {elo && <small>{elo}</small>}</span>
        {time !== undefined && <span className="clock">{clock(time)}</span>}
      </div>
    )
  }
  // Siempre dos botones, activos o no: así los de pasar jugada nunca cambian de sitio.
  const canImprove = !!r?.bestUci && !isBest && r.cls !== 'forced'
  const retrying = branch?.mode === 'retry'
  const actions = (
    <div className="actions">
      {branch
        ? <button className="primary" aria-label="Volver a la partida" onClick={leave}><Icon name="back" size={18} />Volver<span className="long"> a la partida</span></button>
        : <button className="ghost" aria-label="Ver la mejor" disabled={!canImprove} onClick={bestLine}>
            <Icon name="star" size={18} /><span className="long">Ver la mejor</span><span className="short">Mejor</span>
          </button>}
      {branch && !retrying
        ? <button className="ghost" aria-pressed={showBest} disabled={!canImprove} onClick={() => setShowBest(!showBest)}><Icon name="star" size={18} />Mejor</button>
        : <button className="ghost" disabled={!wrong} onClick={branch ? () => setBranch({ ...branch, ucis: [], index: 0 }) : retry}><Icon name="retry" size={18} />Reintentar</button>}
    </div>
  )
  const atStart = !branch && ply === 0
  const atEnd = !branch && ply === moves.length
  const first = <button className="end" onClick={() => go(0)} disabled={atStart} aria-label="Principio"><Icon name="first" /></button>
  const last = <button className="end" onClick={() => go(moves.length)} disabled={atEnd} aria-label="Final"><Icon name="last" /></button>
  const top: Color = flipped ? 'w' : 'b'
  const white = Math.round(win)

  return (
    <div className="review" data-tab={tab}>
      <header className="topbar">
        <button className="icon" onClick={onExit} aria-label="Volver al inicio"><Icon name="back" /></button>
        <nav className="tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'report'} onClick={() => setTab('report')}>Informe</button>
          <button role="tab" aria-selected={tab === 'moves'} onClick={() => setTab('moves')}>Jugadas</button>
        </nav>
        <button className="icon" onClick={() => setFlipped(!flipped)} aria-label="Girar el tablero"><Icon name="flip" /></button>
        <button className="icon" aria-pressed={settings.arrows} aria-label="Flechas de la mejor jugada"
          onClick={() => onSettings({ ...settings, arrows: !settings.arrows })}><Icon name="arrow" /></button>
        <button className="icon" aria-label="Opciones de la revisión" aria-haspopup="dialog" onClick={() => setOptions(true)}><Icon name="options" /></button>
      </header>

      <div className="table">
        <div className="winbar" data-flipped={flipped} aria-label={`Blancas ${white} %, negras ${100 - white} %`} role="img">
          <div className="fill" style={{ '--win': `${win}%` } as React.CSSProperties} />
          <span className="pw">{white}%<span className="who"> {headers.White ?? 'Blancas'}</span></span>
          <span className="score">{cp(evaluation)}</span>
          <span className="pb"><span className="who">{headers.Black ?? 'Negras'} </span>{100 - white}%</span>
        </div>
        {player(top)}
        <Board fen={fen} flipped={flipped} last={step && { from: step.move.from, to: step.move.to }} cls={r?.cls} arrows={arrows} onMove={onMove} />
        {player(top === 'w' ? 'b' : 'w')}
      </div>

      <aside className="panel">
        {redo && (
          <div className="redo" role="status">
            <span>{redo.progress.phase === 'download' ? progressText(redo.progress) : `Nivel ${LEVELS[redo.level].label}: ${redo.progress.done} de ${redo.progress.total}`}</span>
            <button onClick={onCancel}>Cancelar</button>
            <progress value={redo.progress.done} max={redo.progress.total} />
          </div>
        )}
        {notice && !redo && <p className="redo" role="status">{notice}</p>}
        {tab === 'report'
          ? <Report game={game} review={review} me={me} ply={basePly} onSelect={go} onStart={() => { setTab('moves'); go(1) }} />
          : (
            <>
              <div className="coach" aria-live="polite" key={fen}>
                <Coach />
                <div className="bubble">
                  {step && r ? (
                    <>
                      <p className="verdict" style={{ '--c': CLASS_INFO[r.cls].color } as React.CSSProperties}>
                        <ClassIcon cls={r.cls} size={22} /><San san={step.move.san} color={step.move.color} /> {CLASS_INFO[r.cls].verdict}
                        {Math.round(r.loss) >= 2 && <span className="drop" title="Probabilidad de victoria perdida">{`−${Math.round(r.loss)}\u00a0%`}</span>}
                      </p>
                      <p className="moved">{describeMove(step.move)}.</p>
                      <p><CoachText text={text} /></p>
                    </>
                  ) : step ? (
                    <><p className="moved">{describeMove(step.move)}.</p><p>Déjame pensarlo…</p></>
                  ) : branch?.mode === 'retry' ? (
                    <p>Juegan las {fen.split(' ')[1] === 'w' ? 'blancas' : 'negras'}. Mueve en el tablero y busca algo mejor que <San san={moves[origin.current - 1].san} color={moves[origin.current - 1].color} />.</p>
                  ) : (
                    <p>Posición inicial. Avanza con las flechas, o mueve tú para probar otra idea.</p>
                  )}
                </div>
              </div>
              {actions}
              <div className="strip">
                {first}
                {branch
                  ? <ol className="moves branch">{steps.map((s, i) => (
                      <li key={i}><MoveButton move={s.move} review={s.review} current={branch.index === i + 1} onClick={() => setBranch({ ...branch, index: i + 1 })} number /></li>
                    ))}</ol>
                  : <MoveList game={game} review={review} ply={ply} onSelect={go} />}
                {last}
              </div>
              <Graph game={game} review={review} ply={basePly} onSelect={go} />
            </>
          )}
      </aside>

      {options && (
        <Options settings={settings} level={redo?.level ?? level} engineName={ENGINE_NAME[engine]} outdated={engine !== settings.engine}
          onSettings={onSettings} onLevel={(l) => { setOptions(false); onLevel(l) }} onClose={() => setOptions(false)} />
      )}

      <footer className="controls">
        {actions}
        {first}
        <button className="step" onClick={prev} disabled={atStart} aria-label="Anterior"><Icon name="prev" size={28} /></button>
        <button className="step go" onClick={() => { if (tab === 'report') setTab('moves'); next() }} aria-label="Siguiente"
          disabled={branch ? branch.index >= branch.ucis.length : atEnd}><Icon name="next" size={28} /></button>
        {last}
      </footer>
    </div>
  )
}

function MoveButton({ move, review, current, onClick, number }: { move: GameMove; review?: MoveReview; current: boolean; onClick: () => void; number?: boolean }) {
  const n = move.fenBefore.split(' ')[5]
  return (
    <button className="move" aria-current={current || undefined} onClick={onClick}>
      {number && <span className="num">{n}{move.color === 'w' ? '.' : '…'}</span>}
      {review ? <ClassIcon cls={review.cls} size={16} /> : <span className="class-icon" />}
      <San san={move.san} color={move.color} plain />
    </button>
  )
}

function MoveList({ game, review, ply, onSelect }: { game: Game; review: Review; ply: number; onSelect: (n: number) => void }) {
  const ref = useRef<HTMLOListElement>(null)
  const lastMove = useRef(0)
  useEffect(() => {
    const list = ref.current
    // Pasando jugadas deprisa, el desplazamiento suave se quedaría atrás.
    const hurry = performance.now() - lastMove.current < 400
    lastMove.current = performance.now()
    const el = list?.querySelector<HTMLElement>('[aria-current]')
    if (!list) return
    if (!el) { list.scrollTo({ top: 0, left: 0 }); return }
    // Solo se desplaza la lista, nunca la página.
    const a = list.getBoundingClientRect(), b = el.getBoundingClientRect()
    list.scrollTo({
      left: list.scrollLeft + b.left - a.left - (a.width - b.width) / 2,
      top: list.scrollTop + b.top - a.top - (a.height - b.height) / 2,
      behavior: hurry || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    })
  }, [ply])
  const offset = game.moves[0].color === 'b' ? 1 : 0
  return (
    <ol className="moves" ref={ref}>
      {game.moves.map((m, i) => (
        <li key={i} className={m.color === 'w' ? 'w' : 'b'} style={{ gridRow: Math.floor((i + offset) / 2) + 1 }}>
          <span className="num">{m.color === 'w' || i === 0 ? `${m.fenBefore.split(' ')[5]}${m.color === 'w' ? '.' : '…'}` : ''}</span>
          <MoveButton move={m} review={review.moves[i]} current={ply === i + 1} onClick={() => onSelect(i + 1)} />
        </li>
      ))}
    </ol>
  )
}

