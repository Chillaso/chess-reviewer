import type { ReactNode } from 'react'
import type { Color, MoveClass } from './types'

export const CLASS_INFO: Record<MoveClass, { label: string; verdict: string; color: string }> = {
  brilliant: { label: 'Brillante', verdict: 'es brillante', color: '#1fb5a8' },
  great: { label: 'Genial', verdict: 'es genial', color: '#5b8fd0' },
  best: { label: 'La mejor', verdict: 'es la mejor jugada', color: '#6fb04a' },
  excellent: { label: 'Excelente', verdict: 'es excelente', color: '#7fb95e' },
  good: { label: 'Buena', verdict: 'es buena', color: '#86a585' },
  book: { label: 'De libro', verdict: 'es de libro', color: '#b08a66' },
  inaccuracy: { label: 'Imprecisión', verdict: 'es una imprecisión', color: '#eab63e' },
  mistake: { label: 'Error', verdict: 'es un error', color: '#ee924a' },
  miss: { label: 'Ocasión perdida', verdict: 'es una ocasión perdida', color: '#ef7f70' },
  blunder: { label: 'Error grave', verdict: 'es un error grave', color: '#e5484d' },
  forced: { label: 'Forzada', verdict: 'es forzada', color: '#98a39e' },
}

const GLYPH: Partial<Record<MoveClass, string>> = { brilliant: '!!', great: '!', inaccuracy: '?!', mistake: '?', blunder: '??' }
const PATHS: Partial<Record<MoveClass, string>> = {
  best: 'M12 5.200l2.05 4.3 4.7.62-3.45 3.27.87 4.660L12 15.780l-4.17 2.27.87-4.66-3.45-3.27 4.7-.620z',
  excellent: 'M6.5 11h2.200v6.500H6.500zM9.8 11l2.6-5.200c1.3 0 1.9 1 1.6 2.200L13.5 10h3.300c1 0 1.6.9 1.3 1.800l-1.3 4.500c-.2.7-.8 1.2-1.5 1.200H9.800z',
  good: 'M10.2 17.200l-4.3-4.3 1.7-1.7 2.6 2.6 6.2-6.3 1.7 1.700z',
  book: 'M11.4 8c-1.5-1-3.3-1.3-5.4-1.200v9.400c2.1-.1 3.9.2 5.4 1.200zM12.6 8c1.5-1 3.3-1.3 5.4-1.200v9.400c-2.1-.1-3.9.2-5.4 1.200z',
  miss: 'M7.9 6.400L12 10.500l4.1-4.1 1.5 1.500L13.5 12l4.1 4.1-1.5 1.500L12 13.500l-4.1 4.1-1.5-1.500L10.5 12 6.4 7.900z',
  forced: 'M6 10.700h6.300V7.400L18 12l-5.7 4.600v-3.300H6z',
}

export function ClassIcon({ cls, size = 20 }: { cls: MoveClass; size?: number }) {
  return (
    <svg className="class-icon" width={size} height={size} viewBox="0 0 24 24" role="img" aria-label={CLASS_INFO[cls].label}>
      <circle cx="12" cy="12" r="12" fill={CLASS_INFO[cls].color} />
      {GLYPH[cls]
        ? <text x="12" y="17.3" textAnchor="middle" fontSize="15" fontWeight="800" fill="#fff" letterSpacing="-0.5">{GLYPH[cls]}</text>
        : <path d={PATHS[cls]} fill="#fff" />}
    </svg>
  )
}

/** `plain` dibuja siempre la figura clara, para que se lea sobre fondo oscuro. */
export function San({ san, color: side, plain }: { san: string; color: Color; plain?: boolean }) {
  const color = plain ? 'w' : side
  const piece = /^[KQRBN]/.exec(san)?.[0]
  const promo = /=([QRBN])/.exec(san)?.[1]
  const body = (piece ? san.slice(1) : san).replace(/=[QRBN]/, promo ? '=' : '')
  const cut = promo ? body.indexOf('=') + 1 : body.length
  return (
    <span className="san">
      {piece && <img src={`./pieces/${color}${piece}.svg`} alt={piece} />}
      {body.slice(0, cut)}
      {promo && <img src={`./pieces/${color}${promo}.svg`} alt={promo} />}
      {body.slice(cut)}
    </span>
  )
}

/** Texto del tutor con las jugadas dibujadas como en la lista. */
export function CoachText({ text }: { text: string }): ReactNode {
  // La puntuación que sigue a una jugada va pegada a ella para que no salte de línea sola.
  return text.split(/(\[\[[^\]]+\]\][.,:;]?)/).map((part, i) => {
    const m = /^\[\[(.+)\|([wb])\]\](.?)$/.exec(part)
    return m ? <span key={i} className="keep"><San san={m[1]} color={m[2] as Color} />{m[3]}</span> : part
  })
}

const ICONS = {
  prev: 'M15 5l-7 7 7 7', next: 'M9 5l7 7-7 7', first: 'M18 5l-7 7 7 7M7 5v14', last: 'M6 5l7 7-7 7M17 5v14',
  flip: 'M7 4v15M7 4L3.5 7.500M7 4l3.5 3.500M17 20V5M17 20l-3.5-3.500M17 20l3.5-3.5',
  voice: 'M4 9.500v5h3.500L12 18.500v-13L7.5 9.500zM15.5 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11',
  mute: 'M4 9.500v5h3.500L12 18.500v-13L7.5 9.500zM16 9.500l5 5M21 9.500l-5 5',
  back: 'M10 5l-7 7 7 7M3 12h18', star: 'M12 4l2.4 5 5.6.7-4.1 3.8 1.1 5.5-5-2.8-5 2.8 1.1-5.500L4 9.7 9.6 9z',
  retry: 'M4 12a8 8 0 1 0 2.5-5.800M4 4v4.500h4.5', paste: 'M9 4h6v3H9zM9 5.500H6V20h12V5.500h-3',
  file: 'M6 3h8l4 4v14H6zM14 3v4h4', report: 'M5 20V10M12 20V4M19 20v-7', close: 'M6 6l12 12M18 6L6 18',
}
export function Icon({ name, size = 22 }: { name: keyof typeof ICONS; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICONS[name]} />
    </svg>
  )
}

/** El tutor: un búho dibujado para esta aplicación. */
export function Coach({ size = 52 }: { size?: number }) {
  return (
    <svg className="owl" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <path d="M12 12l10 6a22 22 0 0 1 20 0l10-6v24a20 22 0 0 1-40 0z" fill="#c98f55" />
      <path d="M20 42a12 13 0 0 0 24 0c0-5-5-8-12-8s-12 3-12 8z" fill="#f3dfbd" />
      <circle cx="23" cy="29" r="9" fill="#fff" /><circle cx="41" cy="29" r="9" fill="#fff" />
      <circle cx="24.5" cy="29.5" r="4" fill="#1d2321" /><circle cx="39.5" cy="29.5" r="4" fill="#1d2321" />
      <path d="M29 34h6l-3 5z" fill="#eab63e" />
      <path d="M27 45h2M35 45h2M31 49h2" stroke="#c98f55" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}
