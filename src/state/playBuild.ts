import type { Profile } from '../ipc/commands'
import { useLobby } from './lobbyMode'
import { useProfiles } from './profiles'

/** The content target and the persisted Home Play target are separate stores. */
export function selectBuildForPlay(name: string) {
  useProfiles.getState().setSelected(name)
  useLobby.getState().pick({ kind: 'build', name })
}

/** Add and select a successfully installed pack, without waiting on the list IPC. */
export function selectInstalledBuildForPlay(profile: Profile | string) {
  const state = useProfiles.getState()
  if (typeof profile === 'string') selectBuildForPlay(profile)
  else {
    state.rememberInstalled(profile)
    useLobby.getState().pick({ kind: 'build', name: profile.name })
  }
  void state.refresh()
}
