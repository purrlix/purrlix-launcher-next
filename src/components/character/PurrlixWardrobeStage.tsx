import type { RemoteCosmetic } from '../../lib/zeroCatalog'
import { useEffect, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import { FlatFigure } from './FlatFigure'
import { PurrlixFlatCosmetics } from './PurrlixFlatCosmetics'
import type { LocalLook } from '../../lib/purrlixWardrobe'
import { loadWardrobeCape, mountLocalCosmetics } from '../../lib/purrlixCosmeticModel'
import { loadMine3d, type Mine3dModule } from '../../lib/mine3d'
import type { SkinViewEngine } from '../../vendor/mine3d'
import { attachPreviewBudget } from '../../lib/previewBudget'
import { onRenderGate, renderLive } from '../../lib/renderGate'

export function PurrlixWardrobeStage({ skin, slim, worn, emoteRun, face, remote }: {
  skin: string; slim: boolean; worn: LocalLook; emoteRun: number; face: 'front' | 'back'; remote?: RemoteCosmetic | null
}) {
  const stage = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const engine = useRef<SkinViewEngine | null>(null)
  const previewBudget = useRef<ReturnType<typeof attachPreviewBudget> | null>(null)
  const drag = useRef<{ x: number; yaw: number } | null>(null)
  const yaw = useRef(0)
  const [ready, setReady] = useState<Mine3dModule | null>(null)
  const [visible, setVisible] = useState(false)
  const [lost, setLost] = useState(false)
  const [wing, setWing] = useState<'loading' | 'ready' | 'failed' | 'none'>('none')

  useEffect(() => {
    let alive = true
    let instance: SkinViewEngine | null = null
    let observer: ResizeObserver | undefined
    let offGate: (() => void) | undefined
    let canDraw = true
    const el = canvas.current
    const frame = stage.current
    if (!el || !frame) return
    const lose = (e: Event) => { e.preventDefault(); canDraw = false; instance?.stop(); setLost(true) }
    el.addEventListener('webglcontextlost', lose)
    void loadMine3d().then((module) => {
      if (!alive) return
      instance = new module.SkinViewEngine(el, { autoResize: false, autoDetectModel: false, transparent: true, enableEffects: false, enableControls: false })
      engine.current = instance
      const fit = () => {
        if (!instance) return
        // The canvas is hidden until the skin loads; size from the visible frame to avoid stretching the first render.
        const width = frame.clientWidth, height = frame.clientHeight
        if (width === 0 || height === 0) return
        instance.setSize(width, height)
        instance.fitPlayerToFrame({ fillY: .72 })
      }
      fit()
      if (typeof ResizeObserver === 'function') {
        observer = new ResizeObserver(fit)
        observer.observe(frame)
      }
      instance.setStageYaw(yaw.current)
      instance.setContactShadowVisible(true)
      previewBudget.current = attachPreviewBudget(frame, instance)
      const sync = () => {
        if (!instance || !canDraw) return
        if (renderLive()) instance.start()
        else instance.stop()
      }
      offGate = onRenderGate(sync)
      sync()
      setReady(module)
    }).catch(() => { if (alive) setLost(true) })
    return () => {
      alive = false
      observer?.disconnect()
      offGate?.()
      previewBudget.current?.dispose()
      previewBudget.current = null
      el.removeEventListener('webglcontextlost', lose)
      engine.current = null
      instance?.dispose()
    }
  }, [])

  useEffect(() => {
    const view = engine.current
    if (!view || !ready || lost) return
    let alive = true
    const image = new Image()
    image.src = skin
    void image.decode().then(async () => {
      if (!alive) return
      view.setModelType(slim ? ready.SkinModelType.Slim : ready.SkinModelType.Classic)
      await view.setSkin(image)
      if (!alive) return
      view.fitPlayerToFrame({ fillY: .72 })
      setVisible(true)
    }).catch(() => { if (alive) setVisible(false) })
    return () => { alive = false }
  }, [lost, ready, skin, slim])

  useEffect(() => {
    const view = engine.current
    if (!ready || lost || !view) return
    if (!worn.cape) {
      view.clearCape()
      return
    }
    let alive = true
    void loadWardrobeCape(worn.cape).then((image) => {
      if (alive) return view.setCape(image)
    }).catch(() => { if (alive) view.clearCape() })
    return () => { alive = false }
  }, [lost, ready, worn.cape])

  useEffect(() => {
    const view = engine.current
    if (!ready || lost || !view) return
    return mountLocalCosmetics(view, worn, setWing, remote, true)
  }, [lost, ready, worn.head, worn.body, worn.back, worn.pet, worn.cape, remote])

  useEffect(() => {
    yaw.current = face === 'back' ? Math.PI + .2 : .2
    engine.current?.setStageYaw(yaw.current)
  }, [face])

  const [playing, setPlaying] = useState(false)
  useEffect(() => {
    if (!emoteRun) return
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const view = engine.current
    setPlaying(true)
    previewBudget.current?.boost(2300)
    view?.setAnimation(ready?.createSkinAnimation('wave') ?? null)
    const done = setTimeout(() => {
      view?.setAnimation(ready?.createSkinAnimation('idle') ?? null)
      setPlaying(false)
    }, 2300)
    return () => clearTimeout(done)
  }, [emoteRun, ready])

  function begin(event: PointerEvent<HTMLCanvasElement>) {
    if (!visible || lost || event.button !== 0) return
    drag.current = { x: event.clientX, yaw: yaw.current }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  function turn(event: PointerEvent<HTMLCanvasElement>) {
    if (!drag.current) return
    yaw.current = drag.current.yaw + (event.clientX - drag.current.x) * .012
    engine.current?.setStageYaw(yaw.current)
  }

  return (
    <div ref={stage} className="pw-stage-image" data-view={visible && !lost ? '3d' : '2d'} data-facing={face} data-emote-playing={playing} data-imported-wing={wing}>
      <canvas className="pw-canvas" ref={canvas} aria-label="Rotate character preview by dragging"
        hidden={!visible || lost}
        onPointerDown={begin} onPointerMove={turn}
        onPointerUp={() => { drag.current = null }} onPointerCancel={() => { drag.current = null }}
        onLostPointerCapture={() => { drag.current = null }} />
      {wing === 'failed' && visible && !lost && <span className="pw-wing-notice" role="status">Wing model did not load.</span>}
      {(!visible || lost) && <div className={'pw-flat' + (playing ? ' pw-flat-emote' : '')}>
        <FlatFigure url={skin} slim={slim} />
        <PurrlixFlatCosmetics worn={remote ? { ...worn, back: undefined } : worn} />
      </div>}
    </div>
  )
}
