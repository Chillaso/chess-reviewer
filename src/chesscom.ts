import { splitPgn } from './game'

export interface RemoteGame {
  url: string
  pgn: string
  endTime: number
  timeClass: string
  white: { name: string; rating?: number; result: string }
  black: { name: string; rating?: number; result: string }
}

export type Shared =
  | { kind: 'pgn'; games: string[] }
  | { kind: 'chesscom'; id: string; names: string[] }
  | { kind: 'lichess'; id: string }
  | { kind: 'unknown' }

const USER = /^[A-Za-z0-9][\w-]{2,24}$/

/** Entiende lo que llega al compartir o pegar: un PGN, un enlace o el texto de la aplicación. */
export function parseShared(text: string): Shared {
  const t = text.trim()
  // Al compartir, el PGN puede venir precedido de un título.
  const start = t.search(/^\s*\[\w+\s+"/m)
  const moves = start >= 0 ? start : t.search(/(?<!\S)1\.\s*[a-hNBRQKO]/)
  if (moves >= 0) return { kind: 'pgn', games: splitPgn(t.slice(moves)) }
  const link = /chess\.com\/(?:[a-z]{2}(?:_[A-Z]{2})?\/)?(?:analysis\/)?(?:live\/game|daily\/game|game\/live|game\/daily|game)\/([0-9a-f-]{6,})/i.exec(t)
  if (link) return { kind: 'chesscom', id: link[1], names: namesIn(t.replace(/https?:\/\/\S+/g, ' ')) }
  const li = /lichess\.org\/([A-Za-z0-9]{8})(?:[A-Za-z0-9]{4})?(?:[/?#\s]|$)/.exec(t)
  if (li) return { kind: 'lichess', id: li[1] }
  return { kind: 'unknown' }
}

/** La aplicación comparte «Ana vs Luis - https://…» (la palabra del medio cambia con el idioma). */
export function namesIn(text: string): string[] {
  const words = text.trim().replace(/[-–—:\s]+$/, '').split(/\s+/)
  const strip = (w?: string) => (w ?? '').replace(/^[^\w]+|[^\w-]+$/g, '')
  const vs = words.findIndex((w) => /^(vs?\.?|contra|gegen|contre|против|x)$/i.test(w))
  const pair = vs > 0 ? [words[vs - 1], words[vs + 1]] : [words[words.length - 3], words[words.length - 1]]
  return [...new Set(pair.map(strip).filter((w) => USER.test(w)))]
}

class NotFound extends Error {}

async function getJson(url: string) {
  let res: Response
  try {
    // Sin la caché del navegador: al actualizar se quiere lo último que tenga chess.com.
    res = await fetch(url, { cache: 'no-store' })
  } catch {
    throw new Error('No hay conexión con chess.com. Prueba de nuevo o pega el PGN.')
  }
  if (res.status === 404 || res.status === 410) throw new NotFound('No existe')
  if (res.status === 429) throw new Error('chess.com pide esperar un momento. Prueba de nuevo en unos segundos.')
  if (!res.ok) throw new Error(`chess.com no responde bien (${res.status}). Puedes pegar el PGN.`)
  return res.json()
}

const gamesUrl = (user: string) => `https://api.chess.com/pub/player/${encodeURIComponent(user.trim().toLowerCase())}/games`

/** Dirección del mes en curso. */
export const currentMonth = (user: string, now = new Date()) =>
  `${gamesUrl(user)}/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}`

/** Meses con partidas, del más reciente al más antiguo. El mes en curso va siempre: la lista de chess.com puede ir atrasada. */
export async function archives(user: string, now = new Date()): Promise<string[]> {
  try {
    const data = await getJson(`${gamesUrl(user)}/archives`)
    const list = (data.archives as string[]).reverse()
    const month = currentMonth(user, now)
    return list.some((u) => u.slice(-8) >= month.slice(-8)) ? list : [month, ...list]
  } catch (e) {
    if (e instanceof NotFound) throw new Error(`No existe el usuario «${user}» en chess.com.`)
    throw e
  }
}

export async function monthGames(url: string): Promise<RemoteGame[]> {
  let data
  try { data = await getJson(url) } catch (e) {
    if (e instanceof NotFound) return [] // un mes que aún no tiene partidas
    throw e
  }
  return (data.games as any[])
    .filter((g) => g.rules === 'chess' && g.pgn)
    .map((g) => ({
      url: g.url, pgn: g.pgn, endTime: g.end_time, timeClass: g.time_class,
      white: { name: g.white.username, rating: g.white.rating, result: g.white.result },
      black: { name: g.black.username, rating: g.black.rating, result: g.black.result },
    }))
    .reverse()
}

/** Busca una partida por su enlace en el historial público de los jugadores. */
export async function findByLink(id: string, names: string[], months = 12): Promise<string> {
  if (!names.length) {
    throw new Error('El enlace no dice quién juega. Escribe tu usuario de chess.com una vez y vuelve a intentarlo.')
  }
  for (const name of names) {
    let list: string[]
    try { list = await archives(name) } catch (e) {
      if (/No existe/.test((e as Error).message)) continue
      throw e
    }
    for (const url of list.slice(0, months)) {
      const hit = (await monthGames(url)).find((g) => g.url.endsWith('/' + id) || g.pgn.includes(id))
      if (hit) return hit.pgn
    }
  }
  throw new Error('No encuentro esa partida en el historial público. Si acaba de terminar, chess.com tarda unos minutos en publicarla: copia el PGN y pégalo.')
}

export async function lichessPgn(id: string): Promise<string> {
  const res = await fetch(`https://lichess.org/game/export/${id}?clocks=true&evals=false`, { headers: { Accept: 'application/x-chess-pgn' } })
  if (!res.ok) throw new Error('No se ha podido abrir la partida de lichess.')
  return res.text()
}
