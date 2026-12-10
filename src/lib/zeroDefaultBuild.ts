import type { Profile } from '../ipc/commands'

export const ZERO_DEFAULT_VERSION = '1.21.11'
export const ZERO_DEFAULT_BUILD_NAME = 'Zero Client'
export const ZERO_DEFAULT_LOADER = 'fabric'

// Ignore the old generated 1.21.4 Vanilla Quick Play target, even when a
// previous launcher persisted it. Neither delete nor migrate its profile/worlds.
function isLegacyQuickPlay(p: Profile): boolean {
  return /^Minecraft 1\.21\.4(?: \(\d+\))?$/.test(p.name) && p.version === '1.21.4'
    && !p.fabric && (!p.loader || p.loader === 'vanilla')
}

function isZeroDefault(p: Profile): boolean {
  return /^Zero Client(?: \(\d+\))?$/.test(p.name) && p.version === ZERO_DEFAULT_VERSION
    && (p.loader === ZERO_DEFAULT_LOADER || (!p.loader && p.fabric))
}

export function zeroHomeBuild(profiles: Profile[], picked?: string): Profile | undefined {
  // The Mods content target is selected automatically and is not a Play choice.
  return profiles.find((p) => p.name === picked && !isLegacyQuickPlay(p))
    ?? profiles.find(isZeroDefault)
}
