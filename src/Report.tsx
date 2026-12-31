import type { Game, Review, Color, PlayerSummary } from './types'
import { CLASSES } from './review'
import { CLASS_INFO, ClassIcon, Coach } from './ui'
import { PIECE } from './coach'
import { Graph } from './Graph'

const one = (n: number) => n.toLocaleString('es', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

function summary(game: Game, r: Review, me: Color): string {
  const mine = me === 'w' ? r.white : r.black
  const side = me === 'w' ? 'las blancas' : 'las negras'
  const c = mine.counts
  const bad = c.blunder + c.mistake + c.miss
  const best = c.brilliant + c.great
  const tone = mine.accuracy >= 90 ? 'Partida muy precisa' : mine.accuracy >= 78 ? 'Buena partida' : mine.accuracy >= 65 ? 'Partida con altibajos' : 'Partida difícil'
  let worst = -1
  r.moves.forEach((m, i) => { if (game.moves[i].color === me && m.loss >= 10 && (worst < 0 || m.loss > r.moves[worst].loss)) worst = i })
  const parts = [`${tone} de ${side}.`]
  if (best) parts.push(`${best === 1 ? 'Hay una jugada' : `Hay ${best} jugadas`} para enmarcar.`)
  if (!bad) parts.push('Sin errores importantes.')
  else if (worst >= 0) parts.push(`El momento clave fue la jugada ${Math.floor(worst / 2) + 1}, que costó ${Math.round(r.moves[worst].loss)} puntos de probabilidad.`)
  return parts.join(' ')
}

const PHASES = [['opening', 'Apertura'], ['middlegame', 'Medio juego'], ['endgame', 'Final']] as const

export function Report({ game, review, me, ply, onStart, onSelect }: {
  game: Game; review: Review; me: Color; ply: number; onStart: () => void; onSelect: (ply: number) => void
}) {
  const { white, black } = review
  const cell = (p: PlayerSummary, k: 'opening' | 'middlegame' | 'endgame') => (p.phases[k] === undefined ? '–' : Math.round(p.phases[k]!))
  return (
    <div className="report">
      <div className="coach-line">
        <Coach />
        <p className="bubble">{summary(game, review, me)}</p>
      </div>
      <Graph game={game} review={review} ply={ply} onSelect={onSelect} />
      <button className="primary wide start" onClick={onStart}>Empezar el repaso</button>
      <table className="stats">
        <thead>
          <tr><th scope="col"><span className="sr">Dato</span></th><th scope="col">{game.headers.White ?? 'Blancas'}</th><th scope="col">{game.headers.Black ?? 'Negras'}</th></tr>
        </thead>
        <tbody>
          <tr className="accuracy"><th scope="row">Precisión</th><td><b className="w">{one(white.accuracy)}</b></td><td><b className="b">{one(black.accuracy)}</b></td></tr>
          {CLASSES.filter((c) => c !== 'forced' || white.counts[c] + black.counts[c]).map((c) => (
            <tr key={c}>
              <th scope="row"><ClassIcon cls={c} />{CLASS_INFO[c].label}</th>
              {[white, black].map((p, i) => <td key={i} style={{ color: p.counts[c] ? CLASS_INFO[c].color : undefined }} className={p.counts[c] ? '' : 'zero'}>{p.counts[c]}</td>)}
            </tr>
          ))}
        </tbody>
        <tbody>
          {PHASES.map(([k, label]) => (
            <tr key={k}><th scope="row">{label}</th><td>{cell(white, k)}</td><td>{cell(black, k)}</td></tr>
          ))}
        </tbody>
        <tbody>
          {['p', 'n', 'b', 'r', 'q', 'k'].map((p) => (
            <tr key={p}><th scope="row"><img src={`./pieces/w${p.toUpperCase()}.svg`} alt="" />Jugadas de {PIECE[p]}</th><td>{white.pieces[p] ?? 0}</td><td>{black.pieces[p] ?? 0}</td></tr>
          ))}
        </tbody>
      </table>
      {review.opening && <p className="muted opening">{review.opening.name} ({review.opening.eco})</p>}
    </div>
  )
}
