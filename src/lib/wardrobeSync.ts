import { useCallback, useEffect, useRef, useState } from 'react'
import { zeroWardrobeEquip, zeroWardrobeMe } from '../ipc/commands'
import { liveInterval } from './liveInterval'
import { renderLive } from './renderGate'
import { resolveWardrobeSnapshot, type SharedWardrobeSlot, type WardrobeSnapshot } from './zeroCatalog'

type LinkState = 'idle' | 'checking' | 'ready' | 'signed-out' | 'unavailable'
const signedOut = (error: unknown) => String(error) === 'wardrobe_session_ended'
const conflict = (error: unknown) => String(error) === 'wardrobe_conflict'

export function useWardrobeSync(enabled: boolean) {
  const snapshotRef = useRef<WardrobeSnapshot | null>(null)
  const [snapshot, setSnapshot] = useState<WardrobeSnapshot | null>(null)
  const [state, setState] = useState<LinkState>('idle')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const live = useRef(false)
  const epoch = useRef(0)
  const inFlight = useRef(false)

  const save = useCallback((next: WardrobeSnapshot | null) => {
    const old = snapshotRef.current
    if (old && next && old.generation === next.generation && next.revision < old.revision) return
    snapshotRef.current = next
    setSnapshot(next)
  }, [])

  const refresh = useCallback(async (afterWrite = false) => {
    if (!live.current || (inFlight.current && !afterWrite)) return
    const ticket = ++epoch.current
    try {
      const next = resolveWardrobeSnapshot(await zeroWardrobeMe())
      if (!live.current || epoch.current !== ticket) return
      save(next)
      setState('ready')
    } catch (error) {
      if (!live.current || epoch.current !== ticket) return
      if (signedOut(error)) { save(null); setState('signed-out') }
      else setState('unavailable')
    }
  }, [save])

  useEffect(() => {
    ++epoch.current
    live.current = enabled
    inFlight.current = false
    setBusy(false)
    setNotice('')
    save(null)
    setState(enabled ? 'checking' : 'idle')
    if (!enabled) return
    let lastRead = -Infinity
    const poll = () => {
      if (!renderLive() || performance.now() - lastRead < 1_000) return
      lastRead = performance.now()
      void refresh()
    }
    poll()
    const stopPoll = liveInterval(poll, 25_000)
    // Keep a visible-window refresh after switching apps. A render-gate resume
    // can arrive in the same event, so coalesce the two passive reads.
    window.addEventListener('focus', poll)
    return () => {
      ++epoch.current
      live.current = false
      stopPoll()
      window.removeEventListener('focus', poll)
    }
  }, [enabled, refresh, save])

  async function equip(slot: SharedWardrobeSlot, id: string | null) {
    const prior = snapshotRef.current
    if (!live.current || inFlight.current || state !== 'ready' || !prior) return
    inFlight.current = true
    const ticket = ++epoch.current
    setBusy(true)
    setNotice('')
    try {
      const next = resolveWardrobeSnapshot(await zeroWardrobeEquip(prior.generation, slot, id, prior.revision))
      if (!live.current || ticket !== epoch.current) return
      if (next.generation !== prior.generation || next.revision < prior.revision
          || (next.equipped[slot] ?? null) !== id) throw new Error('Unexpected wardrobe response')
      save(next)
      setNotice(id ? 'Selection saved to your website account.' : 'Selection removed from your website account.')
    } catch (error) {
      if (!live.current || ticket !== epoch.current) return
      if (signedOut(error)) {
        save(null)
        setState('signed-out')
        setNotice('Your website session ended. No link to another account was made.')
      } else if (conflict(error)) {
        setState('checking')
        setNotice('Your outfit changed elsewhere. Reloading it; nothing was overwritten.')
        await refresh(true)
      } else {
        setState('checking')
        setNotice('The change could not be confirmed. Checking the website selection now.')
        await refresh(true)
      }
    } finally {
      // A refresh started for this write increments epoch by one. An enable/disable
      // cycle also invalidates this closure; never release another write's lock.
      if (live.current && (ticket === epoch.current || ticket + 1 === epoch.current)) {
        inFlight.current = false
        setBusy(false)
      }
    }
  }

  return { snapshot, state, busy, notice, refresh, equip }
}
