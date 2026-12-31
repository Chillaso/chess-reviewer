import { useRef, type PointerEvent } from 'react'
import type { Game, Review } from './types'
import { CLASS_INFO } from './ui'

const NOTABLE = ['brilliant', 'great', 'mistake', 'miss', 'blunder']

/** Probabilidad de victoria de las blancas a lo largo de la partida; se puede tocar o arrastrar. */
export function Graph({ game, review, ply, onSelect }: { game: Game; review: Review; ply: number; onSelect: (ply: number) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const n = game.moves.length
  const x = (i: number) => (i / n) * 100
  const y = (i: number) => 100 - review.evals[i].win
  const line = review.evals.map((_, i) => `${x(i)},${y(i)}`).join(' ')
  const pick = (e: PointerEvent) => {
    const box = ref.current!.getBoundingClientRect()
    onSelect(Math.max(0, Math.min(n, Math.round(((e.clientX - box.left) / box.width) * n))))
  }
  return (
    <div ref={ref} className="graph" role="img" aria-label="Evolución de la probabilidad de victoria"
      onPointerDown={(e) => { try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* sin captura */ } pick(e) }}
      onPointerMove={(e) => { if (e.buttons) pick(e) }}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none">
        <polygon points={`0,100 ${line} 100,100`} fill="#f1ede2" />
        <line x1="0" x2="100" y1="50" y2="50" stroke="#8d9893" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        <line x1={x(ply)} x2={x(ply)} y1="0" y2="100" stroke="#5fae7b" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
      {review.moves.map((m, i) => (NOTABLE.includes(m.cls) || i + 1 === ply) && (
        <i key={i} className={i + 1 === ply ? 'now' : ''} style={{ left: `${x(i + 1)}%`, top: `${y(i + 1)}%`, background: CLASS_INFO[m.cls].color }} />
      ))}
    </div>
  )
}
