import type { Profile } from '../ipc/commands'

export const ZERO_DEFAULT_VERSION = '1.21.11'
export const ZERO_DEFAULT_BUILD_NAME = 'Zero Client'
export const ZERO_DEFAULT_LOADER = 'fabric'

// The old launcher generated this Vanilla profile on first Play. Keep it and
// its worlds, but don't treat the automatic list selection as a deliberate pick.
function isLegacyQuickPlay(p: Profile): boolean {
  return p.name === 'Minecraft 1.21.4' && p.version === '1.21.4'
    && !p.fabric && (!p.loader || p.loader === 'vanilla')
}

export function zeroHomeBuild(profiles: Profile[], picked: string | undefined, selected: string | null): Profile | undefined {
  return profiles.find((p) => p.name === picked)
    ?? profiles.find((p) => p.name === selected && !isLegacyQuickPlay(p))
    ?? profiles.find((p) => p.name === ZERO_DEFAULT_BUILD_NAME && p.version === ZERO_DEFAULT_VERSION &&
      (p.loader === ZERO_DEFAULT_LOADER || (!p.loader && p.fabric)))
    ?? profiles.find((p) => !isLegacyQuickPlay(p))
}
