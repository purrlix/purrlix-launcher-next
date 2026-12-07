import { useEffect, useRef, useState } from 'react'
import { Icon } from '../Icon'
import { onRenderGate, renderLive } from '../../lib/renderGate'
import { liteOn, onLiteChange } from '../../lib/liteMode'
import './zero-outpost.css'

const prefKey = 'purrlix-home-scene'
const readInteractive = () => {
  try { return localStorage.getItem(prefKey) !== 'static' } catch { return true }
}

type Outpost = ReturnType<typeof import('./zeroOutpostScene')['mountOutpost']>

export function ZeroOutpost({ active }: { active: boolean }) {
  const [enabled, setEnabled] = useState(readInteractive)
  const [ready, setReady] = useState(false)
  const [supported, setSupported] = useState(true)
  const [ineligible, setIneligible] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const activeRef = useRef(active)
  activeRef.current = active

  useEffect(() => {
    if (!enabled || !supported) return
    const canvas = canvasRef.current!
    const root = canvas.closest<HTMLElement>('.lobby-wrap')
    if (!root) return
    const media = matchMedia('(prefers-reduced-motion: reduce)')
    let view = typeof IntersectionObserver === 'undefined'
    let focused = document.hasFocus()
    let disposed = false
    let loading = false
    let instance: Outpost | undefined
    let frame = 0
    let timer = 0
    let dims = { width: 0, height: 0 }
    let last = 0
    let x = 0, y = 0, tx = 0, ty = 0
    const allowed = () => !media.matches && !liteOn()
    const canDraw = () => !disposed && activeRef.current && focused && view && !document.hidden && renderLive() && allowed()
    const sync = () => {
      setIneligible(!allowed())
      if (!allowed()) setReady(false)
      if (!canDraw()) {
        if (frame) cancelAnimationFrame(frame)
        clearTimeout(timer)
        frame = timer = 0
        return
      }
      if (instance) {
        size()
        instance.draw(x, y)
        setReady(true)
        return
      }
      if (loading) return
      loading = true
      void import('./zeroOutpostScene').then(({ mountOutpost }) => {
        if (!canDraw()) return
        instance = mountOutpost(canvas, () => {
          setSupported(false)
          setReady(false)
        })
        size()
        instance.draw(0, 0)
        setReady(true)
      }).catch(() => {
        if (!disposed) {
          setSupported(false)
          setReady(false)
        }
      }).finally(() => { loading = false })
    }
    function size() {
      const width = root!.clientWidth
      const height = root!.clientHeight
      if (width > 0 && height > 0 && (width !== dims.width || height !== dims.height)) {
        dims = { width, height }
        instance?.resize(width, height)
      }
    }
    const schedule = () => {
      if (frame || timer || !instance || !canDraw()) return
      // Pointer-driven only, capped at 20 fps. At rest, there is no render loop.
      timer = window.setTimeout(() => {
        timer = 0
        if (!canDraw()) return
        frame = requestAnimationFrame((time) => {
          frame = 0
          if (!canDraw()) return
          const amount = 1 - Math.exp(-Math.min(80, Math.max(12, time - last)) / 84)
          last = time
          x += (tx - x) * amount
          y += (ty - y) * amount
          if (Math.abs(x - tx) + Math.abs(y - ty) < .018) {
            x = tx
            y = ty
          }
          instance!.draw(x, y)
          if (x !== tx || y !== ty) schedule()
        })
      }, 50)
    }
    const move = (event: PointerEvent) => {
      if (!instance || !canDraw() || event.pointerType === 'touch') return
      const bounds = root.getBoundingClientRect()
      tx = Math.max(-1, Math.min(1, 2 * (event.clientX - bounds.left) / bounds.width - 1))
      ty = Math.max(-1, Math.min(1, 1 - 2 * (event.clientY - bounds.top) / bounds.height))
      schedule()
    }
    const reset = () => { tx = ty = 0; schedule() }
    const onFocus = () => { focused = true; sync() }
    const onBlur = () => { focused = false; tx = ty = 0; sync() }
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => { if (instance && canDraw()) sync() })
    resize?.observe(root)
    const intersection = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(([entry]) => {
      view = !!entry?.isIntersecting
      sync()
    })
    intersection?.observe(root)
    root.addEventListener('pointermove', move, { passive: true })
    root.addEventListener('pointerleave', reset)
    window.addEventListener('focus', onFocus)
    window.addEventListener('blur', onBlur)
    window.addEventListener('resize', sync)
    media.addEventListener('change', sync)
    document.addEventListener('visibilitychange', sync)
    const offLite = onLiteChange(sync)
    const offGate = onRenderGate(sync)
    sync()
    return () => {
      disposed = true
      if (frame) cancelAnimationFrame(frame)
      clearTimeout(timer)
      intersection?.disconnect()
      resize?.disconnect()
      root.removeEventListener('pointermove', move)
      root.removeEventListener('pointerleave', reset)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('resize', sync)
      document.removeEventListener('visibilitychange', sync)
      media.removeEventListener('change', sync)
      offLite()
      offGate()
      instance?.dispose()
    }
  }, [active, enabled, supported])

  const mode = !enabled ? 'still' : !supported || ineligible ? 'fallback' : ready ? 'interactive' : 'loading'
  const toggle = () => {
    const next = !enabled
    try { localStorage.setItem(prefKey, next ? 'interactive' : 'static') } catch {}
    setEnabled(next)
    if (!next) setReady(false)
  }

  return <>
    <div className="zero-outpost-depth" aria-hidden="true" data-scene-mode={mode}>
      <div className="zero-outpost-sky" />
      {enabled && supported ? <canvas ref={canvasRef} /> : null}
    </div>
    <button type="button" className="zero-scene-control" aria-label="Interactive 3D scenery"
      aria-pressed={mode === 'interactive'} onClick={toggle}
      title={mode === 'fallback' ? 'Static wallpaper: reduced motion, low graphics or no WebGL' : 'Toggle interactive 3D wallpaper'}>
      <Icon id="i-image" /><span>{mode === 'interactive' ? '3D scene' : 'Still scene'}</span>
    </button>
  </>
}
