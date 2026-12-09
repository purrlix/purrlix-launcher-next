import { createProfile } from '../ipc/commands'
import { hasTauri } from '../ipc/tauri'
import { selectBuildForPlay, selectInstalledBuildForPlay } from '../state/playBuild'
import { useProfiles } from '../state/profiles'
import purrlixBundles from './purrlixFabricBundles.json'

export const PURRLIX_FABRIC_BUNDLES = purrlixBundles
export const PURRLIX_HUD_VERSION = PURRLIX_FABRIC_BUNDLES[0].minecraft
const CLIENT_PROFILE = 'Purrlix Client'
type Bundle = (typeof PURRLIX_FABRIC_BUNDLES)[number]

let pending: { version: string; promise: ReturnType<typeof setup> } | undefined

// Match Fabric's stable SemVer names, not alphas or betas.
function compatibleLoaderVersion(version: string | null | undefined, min: string): boolean {
  const m = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:\+[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*)?$/.exec(version ?? '')
  if (!m) return false
  const want = min.split('.').map(BigInt)
  const have = m.slice(1).map(BigInt)
  for (let i = 0; i < 3; i++) {
    if (have[i] > want[i]) return true
    if (have[i] < want[i]) return false
  }
  return true
}

async function setup({ minecraft, fabricLoader }: Bundle) {
  if (!hasTauri()) throw new Error('Zero Client setup requires the desktop launcher.')
  await useProfiles.getState().refresh()
  const state = useProfiles.getState()
  const existing = state.profiles.find((p) =>
    (p.name === CLIENT_PROFILE || /^Purrlix Client \((?:[2-9]|[1-9][0-9]+)\)$/.test(p.name)) &&
    p.version === minecraft && p.loader === 'fabric' &&
    compatibleLoaderVersion(p.loader_version, fabricLoader) && !state.guarded.includes(p.name),
  )
  const occupied = new Set(state.profiles.map((p) => p.name.toLowerCase()))
  let name = CLIENT_PROFILE
  for (let n = 2; occupied.has(name.toLowerCase()); n++) name = CLIENT_PROFILE + ' (' + n + ')'
  const profile = existing ?? await createProfile(name, minecraft, true, 'fabric', null, fabricLoader)
  if (existing) selectBuildForPlay(profile.name)
  else selectInstalledBuildForPlay(profile)
  return profile
}

/** Disallow duplicate profile creation when a setup button is re-entered during IPC. */
export function setupPurrlixClient(version = PURRLIX_HUD_VERSION) {
  const bundle = PURRLIX_FABRIC_BUNDLES.find((c) => c.minecraft === version)
  if (!bundle) return Promise.reject(new Error('No verified Purrlix HUD build exists for Minecraft ' + version + '.'))
  if (pending) return pending.version === version
    ? pending.promise
    : Promise.reject(new Error('Another Zero Client build is being set up.'))
  const promise = setup(bundle).finally(() => { pending = undefined })
  pending = { version, promise }
  return promise
}
