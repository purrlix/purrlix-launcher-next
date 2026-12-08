import { useEffect, useId, useState, useSyncExternalStore } from 'react'
import { fpsBoostState, loadProfileSettings, runningGames, setFpsBoost, type FpsBoostState, type Profile } from '../ipc/commands'
import { hasTauri } from '../ipc/tauri'
import { LOADER_NAME } from '../lib/format'
import { hardwareVideo } from '../lib/perfTier'
import { uiConfirm } from '../state/confirm'
import { useGame } from '../state/game'
import { useProfiles } from '../state/profiles'
import { showToast, useUi } from '../state/ui'

type Status = { key: string; boost?: FpsBoostState; reason?: string }
let pending = false
const busyListeners = new Set<() => void>()
const subscribeBusy = (listener: () => void) => {
  busyListeners.add(listener)
  return () => { busyListeners.delete(listener) }
}
const isBusy = () => pending
function setPending(value: boolean) {
  pending = value
  busyListeners.forEach((notify) => notify())
}
export const useFpsBoostBusy = () => useSyncExternalStore(subscribeBusy, isBusy, isBusy)
const keyOf = (p: Profile) => JSON.stringify([p.name, p.version, p.loader, p.loader_version, p.fabric])

async function checkBoost(target: Profile): Promise<Status> {
  const key = keyOf(target)
  const current = useProfiles.getState()
  if (!current.profiles.some((p) => keyOf(p) === key)) return { key, reason: 'This build changed. Select it again.' }
  if (current.guarded.includes(target.name)) return { key, reason: 'Protected build. FPS Boost will not change it.' }
  const [boost, settings] = await Promise.all([fpsBoostState(target.name), loadProfileSettings(target.name)])
  if (!boost || !settings) return { key, reason: 'Could not read this build’s performance setting.' }
  if (!boost.applicable || settings.authorLocked || settings.catalogPackSlug)
    return { key, reason: 'Protected build. FPS Boost will not change it.' }
  const pack = settings as typeof settings & { cfModpackId?: number }
  if (pack.modpackSlug || pack.cfModpackId || pack.embeddedJars?.length)
    return { key, reason: 'Imported pack. Use the guide below without changing the pack’s mods.' }
  return { key, boost }
}

export function PurrlixPerformance({ profile, blocking }: {
  profile?: Profile
  blocking?: boolean
}) {
  const title = useId()
  const desktop = hasTauri()
  const profileKey = profile && keyOf(profile)
  const guarded = useProfiles((s) => !!profile && s.guarded.includes(profile.name))
  const gameRunning = useGame((s) => !!profile && s.list.includes(profile.name))
  const launching = useUi((s) => s.prelaunch.open)
  const [status, setStatus] = useState<Status>()
  const busy = useFpsBoostBusy()
  const [tuneVideo, setTuneVideo] = useState(false)
  const choice = status?.key === profileKey && status?.boost || undefined

  useEffect(() => {
    let alive = true
    setStatus(undefined)
    setTuneVideo(false)
    if (desktop && profile) {
      void checkBoost(profile).then((s) => { if (alive) setStatus(s) }).catch(() => {
        if (alive) setStatus({ key: keyOf(profile), reason: 'Could not load FPS Boost. Reopen Mods to retry.' })
      })
    }
    return () => { alive = false }
  }, [desktop, profileKey, guarded])

  async function toggle() {
    if (!profile || !choice || blocking || busy || pending || gameRunning || launching) return
    setPending(true)
    const target = profile
    const enable = !choice.enabled
    try {
      const mods = choice.vanilla ? 'No mods are installed for this version and loader.' : 'Compatible performance mods may be downloaded.'
      const graphics = tuneVideo ? 'Lighter video settings will be applied.' : 'Existing video settings will be kept.'
      if (!await uiConfirm(
        enable
          ? `Turn on FPS Boost for ${target.name}? It adjusts Java for this build only. ${mods} ${graphics}`
          : `Turn off FPS Boost for ${target.name}? Zero Client removes only Boost-managed mods and restores the video settings saved by Boost, if any.`,
        { title: 'FPS Boost', confirmLabel: enable ? 'Enable Boost' : 'Disable Boost', cancelLabel: 'Cancel', danger: false },
      )) return
      const video = enable ? await hardwareVideo() : undefined
      const current = await checkBoost(target)
      if (!current.boost || current.boost.enabled !== choice.enabled) {
        setStatus(current)
        showToast(current.reason || 'This build’s FPS Boost setting changed. Check it and try again.', 'error')
        return
      }
      if (useUi.getState().prelaunch.open || (await runningGames()).includes(target.name)) {
        showToast('Close Minecraft for this build before changing FPS Boost.', 'error')
        return
      }
      // The native engine owns undo/compatible mods. Never toggle the renderer
      // (Vulkan/Sodium) or silently overwrite a player's existing video settings.
      const boost = await setFpsBoost(target.name, enable, !tuneVideo, video)
      setStatus({ key: keyOf(target), boost })
      showToast(`FPS Boost is ${enable ? 'on' : 'off'} for ${target.name}.`, 'ok')
    } catch {
      showToast('Could not change FPS Boost. Close Minecraft and try again.', 'error')
    } finally {
      setPending(false)
    }
  }

  return <section className="pl-fps-boost" aria-labelledby={title}>
    <div className="pl-fps-boost-head">
      <div>
        <h2 id={title}>FPS Boost</h2>
        <p>Optional, reversible performance settings for one build at a time. FPS varies by PC and world.</p>
      </div>
      {choice && <button type="button" className={'btn sm ' + (choice.enabled ? 'secondary' : 'primary')}
        disabled={busy || blocking || gameRunning || launching} onClick={() => void toggle()}>
        {busy ? 'Applying…' : choice.enabled ? 'Turn off FPS Boost' : 'Turn on FPS Boost'}
      </button>}
    </div>
    {!!profile && <p><b>{profile.name}</b> · {LOADER_NAME(profile)} · Minecraft {profile.version}</p>}
    {choice && !choice.enabled && <label><input type="checkbox" checked={tuneVideo}
      disabled={busy || blocking || gameRunning || launching} onChange={(e) => setTuneVideo(e.target.checked)} />
      {' '}Apply lighter video settings too</label>}
    <p role="status">{
      !desktop ? 'Available in the Windows launcher.'
        : !profile ? 'Create or select a build to start.'
        : gameRunning || launching ? 'Close Minecraft for this build before changing FPS Boost.'
        : choice ? (choice.vanilla ? 'Java and optional video tuning only; no mods for this version and loader.' : 'Java tuning and compatible performance mods, if available.')
          + (choice.enabled ? ' Boost is on.' + (choice.skipped.length ? ` ${choice.skipped.length} incompatible or unavailable mods were skipped.` : '') : ' Boost is off.')
        : status?.key === profileKey ? status?.reason : 'Checking this build…'
    }</p>
  </section>
}
