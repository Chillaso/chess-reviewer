import { useEffect, useRef } from 'react'
import { ENGINE_NAME } from './engine'
import { LEVELS, type Level, type Settings } from './store'
import { Icon } from './ui'

export const BETTER_ARROW = '#3f9d4f'
export const NEXT_ARROW = '#3d7fd6'

export function LevelPicker({ value, onPick }: { value: Level; onPick: (l: Level) => void }) {
  return (
    <div className="segments" role="radiogroup" aria-label="Nivel de análisis">
      {(Object.keys(LEVELS) as Level[]).map((l) => (
        <button key={l} role="radio" aria-checked={value === l} onClick={() => onPick(l)}>{LEVELS[l].label}</button>
      ))}
    </div>
  )
}

function Switch({ label, color, checked, onChange }: { label: string; color?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="switch">
      {color && <i style={{ background: color }} />}
      <span>{label}</span>
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  )
}

/** Opciones que se pueden tocar sin salir de la revisión. */
export function Options({ settings, level, engineName, outdated, onSettings, onLevel, onClose }: {
  settings: Settings
  level: Level
  engineName: string
  /** La revisión se hizo con un motor distinto del elegido. */
  outdated: boolean
  onSettings: (s: Settings) => void
  onLevel: (l: Level) => void
  onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  // Encender una flecha concreta enciende también el botón general.
  const arrow = (key: 'arrowBetter' | 'arrowNext', on: boolean) => {
    const base = settings.arrows ? settings : { ...settings, arrowBetter: false, arrowNext: false }
    const s = { ...base, [key]: on }
    onSettings({ ...s, arrows: s.arrowBetter || s.arrowNext, ...(s.arrowBetter || s.arrowNext ? {} : { arrowBetter: true, arrowNext: true }) })
  }
  return (
    <dialog ref={ref} className="options" onClose={onClose} onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div>
        <header><h2>Opciones</h2><button className="icon" aria-label="Cerrar" onClick={onClose}><Icon name="close" /></button></header>
        <h3>Nivel de análisis</h3>
        <LevelPicker value={level} onPick={(l) => { if (l !== level) onLevel(l) }} />
        <p className="muted">Al cambiarlo se vuelve a analizar la partida y sigues en la misma jugada. Motor: {engineName}.</p>
        {outdated && <button className="ghost wide" onClick={() => onLevel(level)}>Repetir con {ENGINE_NAME[settings.engine]}</button>}
        <h3>Flechas</h3>
        <Switch label="La jugada que era mejor" color={BETTER_ARROW} checked={settings.arrows && settings.arrowBetter} onChange={(v) => arrow('arrowBetter', v)} />
        <Switch label="La mejor jugada ahora" color={NEXT_ARROW} checked={settings.arrows && settings.arrowNext} onChange={(v) => arrow('arrowNext', v)} />
        <h3>Tutor</h3>
        <Switch label="Leer en voz alta" checked={settings.voice} onChange={(voice) => onSettings({ ...settings, voice })} />
      </div>
    </dialog>
  )
}
