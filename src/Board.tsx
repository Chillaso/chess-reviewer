import { useMemo, useRef, useState, type PointerEvent } from 'react'
import { Chess, type Square } from 'chess.js'
import type { Color, MoveClass } from './types'
import { CLASS_INFO, ClassIcon } from './ui'

interface Piece { id: number; type: string; color: Color; square: string }
export interface Arrow { from: string; to: string; color: string }

interface Props {
  fen: string
  flipped: boolean
  last?: { from: string; to: string }
  cls?: MoveClass
  arrows?: Arrow[]
  onMove?: (uci: string) => void
}

let nextId = 1

/** Reutiliza las piezas de la posición anterior para que el movimiento se vea animado. */
function reconcile(old: Piece[], fen: string): Piece[] {
  const want: Omit<Piece, 'id'>[] = []
  for (const row of new Chess(fen).board()) for (const p of row) if (p) want.push({ type: p.type, color: p.color, square: p.square })
  const free = [...old]
  const take = (test: (p: Piece) => boolean) => {
    const i = free.findIndex(test)
    return i < 0 ? undefined : free.splice(i, 1)[0]
  }
  const out: (Piece | null)[] = want.map((w) => {
    const same = take((p) => p.square === w.square && p.type === w.type && p.color === w.color)
    return same ? { ...w, id: same.id } : null
  })
  want.forEach((w, i) => {
    if (!out[i]) out[i] = { ...w, id: take((p) => p.type === w.type && p.color === w.color)?.id ?? nextId++ }
  })
  return (out as Piece[]).sort((a, b) => a.id - b.id)
}

export function Board({ fen, flipped, last, cls, arrows = [], onMove }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const memory = useRef<{ fen: string; pieces: Piece[] }>({ fen: '', pieces: [] })
  if (memory.current.fen !== fen) memory.current = { fen, pieces: reconcile(memory.current.pieces, fen) }
  const pieces = memory.current.pieces

  const [picked, setPicked] = useState<{ fen: string; square: string } | null>(null)
  const [drag, setDrag] = useState<{ square: string; x: number; y: number; moved: boolean; again: boolean } | null>(null)
  const [promo, setPromo] = useState<{ fen: string; from: string; to: string } | null>(null)
  const selected = picked?.fen === fen ? picked.square : null
  const promoting = promo?.fen === fen ? promo : null

  const moves = useMemo(() => (onMove ? new Chess(fen).moves({ verbose: true }) : []), [fen, !!onMove])
  const targets = selected ? moves.filter((m) => m.from === selected) : []

  const xy = (sq: string) => {
    const f = sq.charCodeAt(0) - 97
    const r = Number(sq[1]) - 1
    return flipped ? { x: 7 - f, y: r } : { x: f, y: 7 - r }
  }
  const locate = (e: PointerEvent) => {
    const box = ref.current!.getBoundingClientRect()
    const px = ((e.clientX - box.left) / box.width) * 8
    const py = ((e.clientY - box.top) / box.height) * 8
    const x = Math.floor(px), y = Math.floor(py)
    if (x < 0 || y < 0 || x > 7 || y > 7) return { px, py, square: null }
    const f = flipped ? 7 - x : x
    const r = flipped ? y : 7 - y
    return { px, py, square: (String.fromCharCode(97 + f) + (r + 1)) as Square }
  }
  const attempt = (from: string, to: string) => {
    const options = moves.filter((m) => m.from === from && m.to === to)
    if (!options.length) return false
    setPicked(null)
    if (options[0].promotion) setPromo({ fen, from, to })
    else onMove!(from + to)
    return true
  }
  const down = (e: PointerEvent) => {
    if (!onMove || promoting || e.button > 0) return
    const { square, px, py } = locate(e)
    if (!square) return
    if (selected && selected !== square && attempt(selected, square)) return
    if (moves.some((m) => m.from === square)) {
      try { ref.current!.setPointerCapture(e.pointerId) } catch { /* puntero ya soltado */ }
      setDrag({ square, x: px, y: py, moved: false, again: selected === square })
      setPicked({ fen, square })
    } else setPicked(null)
  }
  const move = (e: PointerEvent) => {
    if (!drag) return
    const { px, py } = locate(e)
    const moved = drag.moved || Math.hypot(px - drag.x, py - drag.y) > 0.25
    if (moved) setDrag({ ...drag, x: px, y: py, moved })
  }
  const up = (e: PointerEvent) => {
    if (!drag) return
    const { square } = locate(e)
    if (drag.moved && square && square !== drag.square) attempt(drag.square, square)
    else if (!drag.moved && drag.again) setPicked(null)
    setDrag(null)
  }

  const cell = (sq: string) => { const p = xy(sq); return { left: `${p.x * 12.5}%`, top: `${p.y * 12.5}%` } }
  const tint = cls ? CLASS_INFO[cls].color : '#e6c84f'
  const files = flipped ? 'hgfedcba' : 'abcdefgh'
  const ranks = flipped ? '12345678' : '87654321'

  return (
    <div ref={ref} className={`board${onMove ? ' playable' : ''}`} role="img" aria-label="Tablero de ajedrez"
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setDrag(null)}>
      {last && [last.from, last.to].map((sq) => (
        <div key={sq} className="hl" style={{ ...cell(sq), background: tint }} />
      ))}
      {selected && <div className="hl picked" style={cell(selected)} />}
      {[...ranks].map((r, i) => <span key={r} className={`coord rank ${i % 2 ? 'on-dark' : 'on-light'}`} style={{ top: `${i * 12.5}%` }}>{r}</span>)}
      {[...files].map((f, i) => <span key={f} className={`coord file ${i % 2 ? 'on-light' : 'on-dark'}`} style={{ left: `${i * 12.5}%` }}>{f}</span>)}
      {pieces.map((p) => {
        const dragging = drag?.moved && drag.square === p.square
        const pos = dragging ? { x: drag.x - 0.5, y: drag.y - 0.5 } : xy(p.square)
        return (
          <img key={p.id} className={`piece${dragging ? ' dragging' : ''}`} draggable={false} alt=""
            src={`./pieces/${p.color}${p.type.toUpperCase()}.svg`}
            style={{ transform: `translate(${pos.x * 100}%, ${pos.y * 100}%)` }} />
        )
      })}
      {targets.map((m) => (
        <div key={m.to + (m.promotion ?? '')} className={`dot${m.captured ? ' capture' : ''}`} style={cell(m.to)} />
      ))}
      {!!arrows.length && (
        <svg className="arrows" viewBox="0 0 8 8" aria-hidden="true">
          {arrows.map((a) => {
            const s = xy(a.from), t = xy(a.to)
            const x1 = s.x + 0.5, y1 = s.y + 0.5, x2 = t.x + 0.5, y2 = t.y + 0.5
            const len = Math.hypot(x2 - x1, y2 - y1)
            const ux = (x2 - x1) / len, uy = (y2 - y1) / len
            const bx = x2 - ux * 0.42, by = y2 - uy * 0.42
            return (
              <g key={a.from + a.to} fill={a.color} stroke={a.color} opacity="0.850">
                <line x1={x1 + ux * 0.3} y1={y1 + uy * 0.3} x2={bx} y2={by} strokeWidth="0.170" />
                <polygon stroke="none" points={`${x2},${y2} ${bx - uy * 0.26},${by + ux * 0.26} ${bx + uy * 0.26},${by - ux * 0.26}`} />
              </g>
            )
          })}
        </svg>
      )}
      {last && cls && (
        <div className={`badge${xy(last.to).x === 7 ? ' edge-x' : ''}${xy(last.to).y === 0 ? ' edge-y' : ''}`} style={cell(last.to)} key={last.from + last.to + cls}><ClassIcon cls={cls} size={24} /></div>
      )}
      {promoting && (
        <div className="promo" onPointerDown={(e) => e.stopPropagation()}>
          {['q', 'n', 'r', 'b'].map((p) => (
            <button key={p} aria-label={p} onClick={() => { setPromo(null); onMove!(promoting.from + promoting.to + p) }}>
              <img src={`./pieces/${fen.split(' ')[1]}${p.toUpperCase()}.svg`} alt="" />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
