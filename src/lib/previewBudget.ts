import { useViewPrefs, type PerfMode } from '../state/viewPrefs'
import { currentSceneFpsCap } from './deviceTier'

/** Keep a calm launcher preview moving without rendering it at monitor refresh rate. */
export function previewFps(base: number, mode: PerfMode, active: boolean): number {
  if (mode === 'high' || active) return base
  return Math.min(base, base <= 30 ? 20 : 30)
}

type PreviewEngine = { maxFps: number; setMaxFps: (value: number) => void }

/** Restore the configured budget immediately during drag, look-around and an explicit emote. */
export function attachPreviewBudget(stage: HTMLElement, engine: PreviewEngine) {
  let activeUntil = 0
  let timer = 0
  const sync = () => {
    const cap = previewFps(currentSceneFpsCap(), useViewPrefs.getState().perf, performance.now() < activeUntil)
    if (engine.maxFps !== cap) engine.setMaxFps(cap)
  }
  const settle = () => {
    const remaining = activeUntil - performance.now()
    timer = remaining > 0 ? window.setTimeout(settle, Math.ceil(remaining)) : 0
    if (timer === 0) sync()
  }
  const boost = (duration = 650) => {
    activeUntil = Math.max(activeUntil, performance.now() + duration)
    if (timer !== 0) return
    sync()
    timer = window.setTimeout(settle, duration)
  }
  const pointer = () => boost()
  stage.addEventListener('pointermove', pointer, { passive: true })
  stage.addEventListener('pointerdown', pointer, { passive: true })
  const offPrefs = useViewPrefs.subscribe((next, previous) => {
    if (next.perf !== previous.perf) sync()
  })
  sync()
  return { boost, dispose() {
    offPrefs()
    stage.removeEventListener('pointermove', pointer)
    stage.removeEventListener('pointerdown', pointer)
    window.clearTimeout(timer)
  } }
}
