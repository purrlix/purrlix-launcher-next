import { useCallback, useMemo, useSyncExternalStore } from 'react'
import { LOCAL_WARDROBE_CHANGED, parseLocalLook, readLocalLook } from './purrlixWardrobe'

function subscribe(listener: () => void): () => void {
  window.addEventListener(LOCAL_WARDROBE_CHANGED, listener)
  window.addEventListener('storage', listener)
  return () => {
    window.removeEventListener(LOCAL_WARDROBE_CHANGED, listener)
    window.removeEventListener('storage', listener)
  }
}

const empty = () => '{}'

export function usePurrlixLocalLook(accountId: string, enabled = true) {
  const snapshot = useCallback(
    () => (enabled ? JSON.stringify(readLocalLook(accountId)) : '{}'),
    [accountId, enabled],
  )
  const raw = useSyncExternalStore(subscribe, snapshot, empty)
  return useMemo(() => parseLocalLook(JSON.parse(raw)), [raw])
}
