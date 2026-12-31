// Genera public/openings.json a partir del catálogo libre de lichess (CC0).
// Clave: FEN sin contadores, resumida; valor: índice del nombre, o -1 si es una
// posición intermedia de una línea de teoría que no tiene nombre propio.
import { writeFileSync } from 'node:fs'
import { Chess } from 'chess.js'
import { positionKey } from '../src/hash.js'

const names = []
const nameIndex = new Map()
const book = {}
const lines = []
for (const f of 'abcde') {
  const res = await fetch(`https://raw.githubusercontent.com/lichess-org/chess-openings/master/${f}.tsv`)
  if (!res.ok) throw new Error(`${f}.tsv: ${res.status}`)
  for (const row of (await res.text()).trim().split('\n').slice(1)) lines.push(row.split('\t'))
}
for (const [eco, name, pgn] of lines) {
  const id = `${eco}|${name}`
  if (!nameIndex.has(id)) { nameIndex.set(id, names.length); names.push([eco, name]) }
  const chess = new Chess()
  for (const san of pgn.replace(/\d+\.+\s*/g, '').trim().split(/\s+/)) {
    chess.move(san)
    book[positionKey(chess.fen())] ??= -1
  }
  book[positionKey(chess.fen())] = nameIndex.get(id)
}
writeFileSync(new URL('../public/openings.json', import.meta.url), JSON.stringify({ names, book }))
console.log(names.length, 'nombres,', Object.keys(book).length, 'posiciones')
