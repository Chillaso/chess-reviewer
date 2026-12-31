// Copia el motor desde node_modules a public/engine. El completo pesa casi 100 MB
// (y va en dos versiones: con varios hilos y con uno, para donde no se pueda):
// se parte en trozos para que una descarga cortada no obligue a empezar de cero.
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'

const from = new URL('../node_modules/stockfish/', import.meta.url)
const to = new URL('../public/engine/', import.meta.url)
const PART = 20_000_000

rmSync(to, { recursive: true, force: true })
mkdirSync(to, { recursive: true })
copyFileSync(new URL('Copying.txt', from), new URL('Copying.txt', to))
const engines = {}
for (const [build, name] of [['threads', 'stockfish-19'], ['single', 'stockfish-19-single'], ['lite', 'stockfish-19-lite-single']]) {
  copyFileSync(new URL(`bin/${name}.js`, from), new URL(`${name}.js`, to))
  const wasm = readFileSync(new URL(`bin/${name}.wasm`, from))
  const parts = []
  for (let i = 0; i * PART < wasm.length; i++) {
    parts.push(`${name}.${i}.wasm`)
    writeFileSync(new URL(parts[i], to), wasm.subarray(i * PART, (i + 1) * PART))
  }
  engines[build] = { script: `${name}.js`, parts, bytes: wasm.length }
}
writeFileSync(new URL('../src/engine-files.json', import.meta.url), JSON.stringify(engines, null, 2) + '\n')
console.log('Motor preparado:', Object.entries(engines).map(([k, e]) => `${k} ${e.parts.length} partes`).join(', '))
