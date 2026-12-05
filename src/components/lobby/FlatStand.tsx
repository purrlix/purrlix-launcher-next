import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { lobbyFigureBox } from '../../lib/lobbyFrame'
import { stageGeom } from '../../lib/lobbyStill'
import { FlatFigure } from '../character/FlatFigure'

/**
 * Плоская фигурка скина ровно там, где встанет 3D: ноги на той же линии, рост тот же
 * (lib/lobbyFrame). Иначе смена заглушки на 3D (LobbyFigure) или 3D на лёгкую графику
 * (LobbyCharacter) выглядела прыжком фигуры. Кладётся в .lobby-char — по нему и меряется.
 */
export function FlatStand({ url, slim, onReady, accessories }: { url: string; slim?: boolean; onReady?: () => void; accessories?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState<{ top: number; height: number } | null>(null)
  useLayoutEffect(() => {
    const stage = ref.current?.parentElement
    if (!stage) return
    const place = () => {
      const g = stageGeom(stage)
      if (g.w <= 0 || g.h <= 0) return
      const { feet, tall } = lobbyFigureBox(g.h, g.top, g.scene)
      setBox({ top: feet - tall, height: tall })
    }
    place()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(place)
    ro.observe(stage)
    return () => ro.disconnect()
  }, [])
  return (
    <div ref={ref} className="lobby-flat-stand" style={box ? { top: box.top, height: box.height } : { visibility: 'hidden' }}>
      {accessories
        ? <div className="purrlix-lobby-flat-model"><FlatFigure url={url} slim={slim} onReady={onReady} />{accessories}</div>
        : <FlatFigure url={url} slim={slim} onReady={onReady} />}
    </div>
  )
}
