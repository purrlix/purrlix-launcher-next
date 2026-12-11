import { Suspense, lazy, useEffect, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { useIdle3d } from '../../lib/lazy3d'
import { useRenderLive } from '../../lib/renderGate'
import { useGame } from '../../state/game'
import { useUi } from '../../state/ui'
import { Guard } from '../Guard'
import { hostEl, inLobby, keep, markHidden, markShown, notify, subscribe } from './lobbyKeep'

const LobbyCharacter = lazy(() => import('./LobbyCharacter').then((m) => ({ default: m.LobbyCharacter })))

/** Столько сцена ждёт возврата в лобби на паузе, потом освобождает видеопамять. */
const PARK_MS = 10 * 60_000
const ZERO_PARK_MS = 15_000

/**
 * Keep the Home 3D context while a player briefly switches screens. In Zero's
 * local workspace, don't build it off-screen, park it for only 15 seconds,
 * and release it before Wardrobe or a foreground game needs GPU memory.
 * Upstream cloud screens retain their existing background warm-up policy.
 */
export function LobbyKeeper({ purrlix = false }: { purrlix?: boolean }) {
  const lobbyMounted = useSyncExternalStore(subscribe, inLobby, () => false)
  const logged = useUi((s) => s.logged)
  const here = lobbyMounted && logged
  const playing = useGame((s) => s.list.length > 0)
  const wardrobe = useUi((s) => s.screen === 'skins')
  const renderLive = useRenderLive()
  const active = here && (!purrlix || renderLive)
  const want3d = useIdle3d(!purrlix || active)
  const [kept, setKept] = useState(false)
  // Сцену уже снимали (долго без лобби, игра, сбой): новая — только по возврату в лобби.
  const [released, setReleased] = useState(false)
  // Сцена упала: новая попытка — со следующего входа в лобби, а не тут же по кругу.
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!here) setFailed(false)
  }, [here])
  useEffect(() => {
    if (!want3d || failed || kept) return
    if (active) {
      setReleased(false)
      setKept(true)
    } else if (!purrlix && !released && !playing) setKept(true)
  }, [want3d, active, failed, kept, released, playing, purrlix])
  useEffect(() => {
    if (!kept || active) return
    const drop = () => {
      setReleased(true)
      setKept(false)
    }
    // Home and Wardrobe don't compete for WebGL memory. Also release
    // immediately when the native render gate says a running game took focus.
    if (playing || (purrlix && wardrobe)) return drop()
    const t = window.setTimeout(drop, purrlix ? ZERO_PARK_MS : PARK_MS)
    return () => window.clearTimeout(t)
  }, [kept, active, playing, purrlix, wardrobe])
  const live = kept && want3d
  // Сцены нет — лобби снова нужна заглушка (LobbyFigure слушает keep).
  useEffect(() => {
    if (live || !keep.shown) return
    keep.shown = false
    notify()
  }, [live])
  const crashed = () => {
    // Упала в лобби — новая попытка со следующего входа; упала вне лобби — следующий вход и есть она.
    if (here) setFailed(true)
    setReleased(true)
    setKept(false)
    setAttempt((n) => n + 1)
  }
  if (!live) return null
  return createPortal(
    <Guard key={attempt} what="Персонаж лобби" silent onError={crashed}>
      <Suspense fallback={null}>
        <LobbyCharacter on={active} purrlixLobby={purrlix} onShown={markShown} onHidden={markHidden} />
      </Suspense>
    </Guard>,
    hostEl(),
  )
}
