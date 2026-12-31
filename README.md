# Repaso

Revisor de partidas de ajedrez en el navegador: clasifica cada jugada, explica por qué es buena o mala y muestra la probabilidad de victoria de cada bando. No tiene backend: el análisis se hace en el dispositivo con Stockfish 19 (WebAssembly).

No tiene relación con chess.com.

## Traer una partida

- **Usuario de chess.com**: lista las partidas recientes con la API pública.
- **Pegar**: un PGN, un enlace o el texto que comparte la aplicación de chess.com.
- **Archivo** `.pgn`, también arrastrándolo.
- **Compartir**: en Android, con la aplicación instalada; en iPhone, con un atajo que abre `…/#text=<texto codificado>` (los pasos están en la portada).

Un enlace de chess.com no trae las jugadas. Se buscan en el historial público de los jugadores que nombra el texto compartido o, si no nombra a nadie, en el del usuario guardado.

## Desarrollo

```bash
npm install
npm run dev
npm test
npm run build
npm run openings   # regenera public/openings.json
```

Cada push a `main` publica en GitHub Pages (Settings → Pages → Source: GitHub Actions).

## Motor

`npm run engine` (se ejecuta solo antes de `dev` y `build`) copia Stockfish 19 desde npm a `public/engine`, partido en trozos.

- **Completo**: la red grande, 99 MB que se descargan una vez. Usa varios hilos con una sola copia en memoria. Eso exige las cabeceras COOP/COEP, que GitHub Pages no permite: las añade `public/sw.js`, y por eso el primer análisis recarga la página una vez (`src/isolate.ts`). Sin ellas se usa la versión de un hilo.
- **Ligero**: 2 MB. Se elige a mano, o entra solo si el completo no arranca o la última vez cerró la página por falta de memoria.

## Cómo se clasifica

La evaluación del motor se convierte en probabilidad de victoria (fórmula de lichess; las tablas cuentan como media victoria). Según los puntos perdidos frente a la mejor jugada: excelente < 2, buena < 5, imprecisión < 10, error < 20, error grave ≥ 20.

- **De libro**: la posición está en el catálogo de aperturas.
- **Brillante**: entrega una pieza y es la mejor jugada, o casi, sin estar ya ganado.
- **Genial**: la única buena; la siguiente opción pierde 10 puntos o más.
- **Ocasión perdida**: no castiga un error del rival.

chess.com no publica todo su método, así que las etiquetas y la precisión se parecen, pero no son idénticas.

## Obras de terceros

- [Stockfish.js 19](https://github.com/nmrugg/stockfish.js), GPLv3 (se publica en `engine/Copying.txt`).
- Piezas de Colin M.L. Burnett, GPLv2+.
- [Aperturas de lichess](https://github.com/lichess-org/chess-openings), CC0.
