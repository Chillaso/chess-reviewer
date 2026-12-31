// Los hilos auxiliares de Stockfish también arrancan desde aquí, con este nombre.
if (self.name.startsWith('em-pthread')) importScripts('./engine/stockfish-19.js')
else {
// Arranca Stockfish con un módulo ya descargado y compilado por la página, para que
// varios motores compartan la misma copia en vez de bajar y compilar una cada uno.
addEventListener('message', ({ data }) => {
  const { module, script } = data
  self.fetch = async () => new Response(new Uint8Array(1))
  WebAssembly.instantiateStreaming = async (_, imports) => ({ module, instance: await WebAssembly.instantiate(module, imports) })
  importScripts(script)
}, { once: true })
}
