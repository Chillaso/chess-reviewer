/**
 * Los hilos necesitan que la página llegue «aislada», con unas cabeceras que GitHub Pages no deja
 * poner. Las añade nuestro service worker, así que en la primera visita hay que recargar una vez.
 * La partida elegida se guarda y se retoma al volver.
 */
const PENDING = 'repaso:pending'
const TRIED = 'repaso:isolated'

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

async function newestWorkerActive() {
  const reg = await navigator.serviceWorker.ready
  const sw = reg.installing ?? reg.waiting
  if (!sw) return
  await new Promise<void>((resolve) => {
    sw.addEventListener('statechange', () => { if (sw.state === 'activated' || sw.state === 'redundant') resolve() })
  })
}

/** Devuelve true si se va a recargar; quien llama no debe seguir. */
export async function isolate(pgn: string): Promise<boolean> {
  try {
    if (!import.meta.env.PROD || self.crossOriginIsolated || !('serviceWorker' in navigator)) return false
    if (sessionStorage.getItem(TRIED)) return false
    sessionStorage.setItem(TRIED, '1')
    const reg = await navigator.serviceWorker.getRegistration()
    if (!reg) return false
    await Promise.race([newestWorkerActive(), wait(6000)])
    if (!reg.active) return false
    sessionStorage.setItem(PENDING, pgn)
    location.reload()
    return true
  } catch {
    return false
  }
}

export function takePending(): string {
  try {
    const pgn = sessionStorage.getItem(PENDING) ?? ''
    sessionStorage.removeItem(PENDING)
    return pgn
  } catch {
    return ''
  }
}
