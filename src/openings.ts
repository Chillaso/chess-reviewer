import { positionKey } from './hash.js'

interface Data { names: [string, string][]; book: Record<string, number> }
export interface Openings { lookup(fen: string): { eco: string; name: string } | 'line' | null }

let cached: Promise<Openings> | null = null

export function makeOpenings(data: Data): Openings {
  return {
    lookup(fen) {
      const i = data.book[positionKey(fen)]
      if (i === undefined) return null
      if (i < 0) return 'line'
      const [eco, name] = data.names[i]
      return { eco, name: spanishName(name) }
    },
  }
}

export function loadOpenings(): Promise<Openings> {
  cached ??= fetch(new URL('openings.json', document.baseURI))
    .then((r) => { if (!r.ok) throw new Error('No se pudo cargar el libro de aperturas'); return r.json() })
    .then(makeOpenings)
  cached.catch(() => { cached = null })
  return cached
}

const FULL: Record<string, string> = {
  'Ruy Lopez': 'Apertura española', 'Italian Game': 'Apertura italiana', 'Scotch Game': 'Apertura escocesa',
  'English Opening': 'Apertura inglesa', 'Vienna Game': 'Apertura vienesa', "Bishop's Opening": 'Apertura de alfil',
  "Queen's Gambit Declined": 'Gambito de dama rehusado', "Queen's Gambit Accepted": 'Gambito de dama aceptado',
  "Queen's Gambit": 'Gambito de dama', "King's Gambit": 'Gambito de rey', "King's Gambit Accepted": 'Gambito de rey aceptado',
  "King's Gambit Declined": 'Gambito de rey rehusado', "Queen's Pawn Game": 'Apertura de peón de dama',
  "King's Pawn Game": 'Apertura de peón de rey', "King's Pawn Opening": 'Apertura de peón de rey',
  "King's Knight Opening": 'Apertura de caballo de rey', 'Four Knights Game': 'Apertura de los cuatro caballos',
  'Three Knights Opening': 'Apertura de los tres caballos', "King's Indian Defense": 'Defensa india de rey',
  "Queen's Indian Defense": 'Defensa india de dama', "King's Indian Attack": 'Ataque indio de rey',
  'Old Indian Defense': 'Defensa india antigua', 'Center Game': 'Apertura del centro', 'Catalan Opening': 'Apertura catalana',
  'London System': 'Sistema Londres', "Petrov's Defense": 'Defensa Petrov', 'Polish Opening': 'Apertura polaca',
  'Hungarian Opening': 'Apertura húngara', 'Two Knights Defense': 'Defensa de los dos caballos',
  'Fried Liver Attack': 'Ataque Fegatello', 'Main Line': 'línea principal', 'Exchange Variation': 'variante del cambio',
  'Advance Variation': 'variante del avance', 'Dragon Variation': 'variante del dragón', 'Classical Variation': 'variante clásica',
}
const ADJ: Record<string, string> = {
  Sicilian: 'siciliana', French: 'francesa', Scandinavian: 'escandinava', Dutch: 'holandesa', Slav: 'eslava',
  'Semi-Slav': 'semieslava', Modern: 'moderna', Indian: 'india', English: 'inglesa', Hungarian: 'húngara', Polish: 'polaca',
  Closed: 'cerrada', Open: 'abierta', Classical: 'clásica', Accelerated: 'acelerada', Berlin: 'berlinesa',
  Portuguese: 'portuguesa', Danish: 'danés', Latvian: 'letón', Elephant: 'del elefante', Mexican: 'mexicana', Czech: 'checa',
  "King's": 'de rey', "Queen's": 'de dama', Lion: 'del león', Normal: 'normal', Russian: 'rusa',
}
const KIND: Record<string, string> = {
  Defense: 'Defensa', Attack: 'Ataque', Gambit: 'Gambito', Variation: 'variante', Opening: 'Apertura',
  System: 'Sistema', Game: 'Apertura', Countergambit: 'Contragambito', Line: 'línea', Formation: 'Formación',
}
const TAIL: Record<string, string> = { Accepted: ' aceptado', Declined: ' rehusado' }

function spanishPart(part: string): string {
  if (FULL[part]) return FULL[part]
  const m = /^(.*?)\s*\b(Defense|Attack|Gambit|Variation|Opening|System|Game|Countergambit|Line|Formation)(?: (Accepted|Declined))?$/.exec(part)
  if (!m || !m[1]) return part.replace(/^with /, 'con ')
  return `${KIND[m[2]]} ${ADJ[m[1]] ?? m[1]}${m[3] ? TAIL[m[3]] : ''}`
}

/** Traduce los nombres habituales; los propios (Najdorf, Winawer…) quedan igual. */
export function spanishName(name: string): string {
  const [family, rest] = name.split(/: (.*)/s)
  const parts = [family.split(', ').map(spanishPart).join(', ')]
  if (rest) parts.push(rest.split(', ').map(spanishPart).join(', '))
  return parts.join(': ')
}
