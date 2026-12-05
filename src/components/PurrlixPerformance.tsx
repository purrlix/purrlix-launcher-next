import { useEffect, useRef, useState } from 'react'
import { fpsBoostState, loadProfileSettings, runningGames, setFpsBoost, type FpsBoostState } from '../ipc/commands'
import { hasTauri } from '../ipc/tauri'
import { hardwareVideo } from '../lib/perfTier'
import { PURRLIX_HUD_VERSION } from '../lib/setupPurrlixClient'
import { uiConfirm } from '../state/confirm'
import { useGame } from '../state/game'
import { useLobby } from '../state/lobbyMode'
import { useProfiles } from '../state/profiles'
import { showToast, useUi } from '../state/ui'

const CLIENT_NAME = /^Purrlix Client(?: \((?:[2-9]|[1-9][0-9]+)\))?$/
type Boost = FpsBoostState & { profile: string }

async function getSupportedBoost(name: string): Promise<Boost | null> {
  const state = useProfiles.getState()
  const profile = state.profiles.find((p) => p.name === name)
  if (!profile || !CLIENT_NAME.test(name) || profile.loader !== 'fabric' ||
      profile.version !== PURRLIX_HUD_VERSION || state.guarded.includes(name)) return null

  const [boost, settings] = await Promise.all([fpsBoostState(name), loadProfileSettings(name)])
  const pack = settings as (typeof settings & { cfModpackId?: number })
  if (!boost || boost.applicable === false || !pack ||
      pack.authorLocked || pack.catalogPackSlug || pack.modpackSlug || pack.cfModpackId ||
      !!pack.embeddedJars?.length) return null
  return { ...boost, profile: name }
}

/** An explicit change to the local client profile, never an automatic change to existing packs. */
export function PurrlixPerformance() {
  const selected = useProfiles((s) => s.selected)
  const profiles = useProfiles((s) => s.profiles)
  const guarded = useProfiles((s) => s.guarded)
  const lobbyPick = useLobby((s) => s.picked)
  const name = lobbyPick?.kind === 'build' && profiles.some((p) => p.name === lobbyPick.name) ? lobbyPick.name : selected
  const gameRunning = useGame((s) => !!name && s.list.includes(name))
  const launching = useUi((s) => s.prelaunch.open)
  const [boost, setBoost] = useState<Boost | null>(null)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const desktop = hasTauri()

  useEffect(() => {
    let alive = true
    setBoost(null)
    if (desktop && name) {
      void getSupportedBoost(name).then((st) => { if (alive) setBoost(st) }).catch(() => {})
    }
    return () => { alive = false }
  }, [desktop, name, profiles, guarded])

  const choice = boost?.profile === name ? boost : null

  async function toggle() {
    if (!choice || busy || lock.current || gameRunning || launching) return
    lock.current = true
    setBusy(true)
    const target = choice.profile
    try {
      const enable = !choice.enabled
      if (!await uiConfirm(
        enable
          ? `Enable FPS Boost in ${target}? This downloads compatible performance mods and applies lighter video and Java settings to this build only.`
          : `Turn off FPS Boost in ${target}? Purrlix removes the mods managed by Boost and restores the video settings it saved.`,
        { title: 'FPS Boost', confirmLabel: enable ? 'Enable Boost' : 'Disable Boost', cancelLabel: 'Cancel', danger: false },
      )) return
      // Revalidate after the confirmation and hardware probe, which can take time.
      const video = enable ? await hardwareVideo() : undefined
      const current = await getSupportedBoost(target)
      if (!current || current.enabled !== choice.enabled) {
        showToast('This build changed. Open HUD again to refresh FPS Boost.', 'error')
        return
      }
      if (useUi.getState().prelaunch.open || (await runningGames()).includes(target)) {
        showToast('Close Minecraft before changing FPS Boost.', 'error')
        return
      }
      // Use the profile's current renderer preference. Never enable Vulkan implicitly.
      const result = await setFpsBoost(target, enable, false, video)
      setBoost({ ...result, profile: target })
      showToast(enable ? 'FPS Boost is on for ' + target + '.' : 'FPS Boost is off for ' + target + '.', 'ok')
    } catch {
      showToast('Could not change FPS Boost. Close Minecraft and check your connection before retrying.', 'error')
    } finally {
      setBusy(false)
      lock.current = false
    }
  }

  return (
    <section className="purrlix-hud-setup" aria-labelledby="purrlix-performance-title">
      <h2 id="purrlix-performance-title">FPS Boost</h2>
      <p>Optional: add compatible performance mods and lighter settings to your Purrlix Client build. Other modpacks stay unchanged.</p>
      {choice && <div className="purrlix-hud-actions">
        <button type="button" className={'btn md ' + (choice.enabled ? 'secondary' : 'primary')}
          disabled={busy || gameRunning || launching} onClick={() => void toggle()}>
          {busy ? 'Applying…' : choice.enabled ? 'Turn off FPS Boost' : 'Turn on FPS Boost'}
        </button>
      </div>}
      <p role="status" style={{ marginBlockStart: 8 }}>
        {!desktop ? 'Available in the Windows launcher.'
          : !choice ? 'Select a local Purrlix Client Fabric 1.21.11 build to use FPS Boost.'
          : gameRunning || launching ? 'Close Minecraft before changing FPS Boost.'
          : choice.enabled ? `On for ${choice.profile}.${choice.skipped.length ? ` ${choice.skipped.length} incompatible or unavailable mods were skipped.` : ''}`
          : `Off for ${choice.profile}.`}
      </p>
      <details style={{ marginBlockStart: 14 }}>
        <summary>Compare FPS fairly</summary>
        <ol>
          <li>Use the same Minecraft version, mods, world, position, resolution, render distance and simulation distance in both launchers.</li>
          <li>For the test only, turn VSync off and set Max Framerate to Unlimited in Video Settings. A 120 FPS cap cannot show 200 FPS.</li>
          <li>Turn shaders off in both, wait 30 seconds for chunks to settle, then compare the HUD or F3 counter. Restore your usual cap afterward to keep the laptop cooler.</li>
        </ol>
      </details>
    </section>
  )
}
