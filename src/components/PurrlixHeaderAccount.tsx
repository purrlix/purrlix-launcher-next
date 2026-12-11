import { useEffect, useRef, useState } from 'react'
import { msProfile } from '../ipc/commands'
import { Icon } from './Icon'
import { useZeroAccount } from './ZeroSignIn'
import { useAccounts } from '../state/accounts'
import { openAccountAdd } from '../state/accountAdd'
import { selectedLocalLobbyLook } from '../lib/lobbySkin'
import { LOOK_EVENT } from '../lib/gameProfile'

const DEFAULT_SKIN = '/purrlix-steve.png'

function SkinHead({ accountId, microsoft }: { accountId: string; microsoft: boolean }) {
  const [microsoftSkin, setMicrosoftSkin] = useState<{ id: string; url: string } | null>(null)
  const [localSkin, setLocalSkin] = useState(() => selectedLocalLobbyLook(accountId).skin)
  const skin = microsoft
    ? (microsoftSkin?.id === accountId ? microsoftSkin.url : DEFAULT_SKIN)
    : (localSkin || DEFAULT_SKIN)
  const [failedSkin, setFailedSkin] = useState<string | null>(null)
  const shown = failedSkin === skin ? DEFAULT_SKIN : skin

  useEffect(() => {
    let generation = 0
    const refresh = () => {
      if (!microsoft) {
        setLocalSkin(selectedLocalLobbyLook(accountId).skin)
        return
      }
      if (!accountId) return
      const current = ++generation
      void msProfile(accountId).then((profile) => {
        if (current === generation) {
          setMicrosoftSkin(profile?.skin ? { id: accountId, url: profile.skin } : null)
          setFailedSkin(null)
        }
      }).catch(() => {
        if (current === generation) setMicrosoftSkin(null)
      })
    }
    refresh()
    window.addEventListener(LOOK_EVENT, refresh)
    return () => {
      generation++
      window.removeEventListener(LOOK_EVENT, refresh)
    }
  }, [accountId, microsoft])

  // Orthographic projection of the three visible faces. Each face samples its
  // own Minecraft skin UVs, including the transparent outer hat layer.
  const faces = [
    { name: 'front', transform: 'matrix(1.86 .34 0 2.02 3 5)', base: [8, 8], overlay: [40, 8] },
    { name: 'side', transform: 'matrix(.87 -.51 0 2.02 17.88 7.72)', base: [16, 8], overlay: [48, 8] },
    { name: 'top', transform: 'matrix(1.86 .34 -.87 .51 9.96 .92)', base: [8, 0], overlay: [40, 0] },
  ] as const

  return (
    <svg className="purrlix-pixel-head" aria-hidden="true" width="44" height="40" viewBox="0 0 27 26">
      {faces.map(({ name, transform, base, overlay }) => (
        <g key={name} transform={transform} className={'purrlix-head-face purrlix-head-face--' + name}>
          <svg width="8" height="8" viewBox="0 0 8 8" overflow="hidden">
            {[base, overlay].map(([x, y]) => (
              <image key={x} width="64" height="64" x={-x} y={-y} href={shown}
                preserveAspectRatio="xMinYMin meet" onError={() => { if (shown !== DEFAULT_SKIN) setFailedSkin(shown) }} />
            ))}
          </svg>
        </g>
      ))}
    </svg>
  )
}

export function PurrlixHeaderAccount({ openSettings, settingsOpen }: { openSettings: () => void; settingsOpen?: boolean }) {
  const zero = useZeroAccount(s => s.profile)
  const accounts = useAccounts((s) => s.list)
  const activeId = useAccounts((s) => s.active)
  const active = accounts.find((a) => a.id === activeId) || accounts[0]
  const menu = useRef<HTMLDetailsElement>(null)
  const close = () => { if (menu.current) menu.current.open = false }
  useEffect(() => {
    const onPointer = (e: PointerEvent) => {
      if (menu.current?.open && e.target instanceof Node && !menu.current.contains(e.target)) close()
    }
    document.addEventListener('pointerdown', onPointer)
    return () => document.removeEventListener('pointerdown', onPointer)
  }, [])
  return (
    <div className="purrlix-header-actions">
      <details ref={menu} className="purrlix-account-control" onKeyDown={(e) => {
        if (e.key === 'Escape' && menu.current?.open) {
          e.stopPropagation()
          close()
          menu.current.querySelector('summary')?.focus()
        }
      }}>
        <summary className="btn sm secondary purrlix-account-chip" aria-label={active ? 'Accounts: ' + active.nick : zero ? 'Accounts: ' + zero.handle : 'Accounts'}>
          <span className="purrlix-account-head">
            <SkinHead accountId={active?.id || ''} microsoft={active?.kind === 'microsoft'} />
          </span>
          <span className="purrlix-account-label">
            <b>{active?.nick || zero?.display_name || zero?.handle || 'Player'}</b>
            <small>{active?.kind === 'microsoft' ? 'Microsoft account' : active ? 'Local account' : zero ? 'Zero account' : 'No game account'}</small>
          </span>
          <Icon id="i-chev-r" />
        </summary>
        <div className="purrlix-account-pop">
          <div className="zero-account-intro">
            <strong>{active?.nick || zero?.display_name || zero?.handle || 'Player'}</strong>
            <small>{active?.kind === 'microsoft' ? 'Microsoft account' : active ? 'Local game account' : zero ? 'Zero account' : 'No game account'}</small>
          </div>
          {zero && <small>Zero account · @{zero.handle}</small>}
          {accounts.length > 1 ? accounts.map((a) =>
            <button type="button" key={a.id} className="btn sm secondary" aria-pressed={a.id === active?.id} onClick={() => {
              useAccounts.getState().setActive(a.id)
              close()
            }}>{a.nick} · {a.kind === 'microsoft' ? 'Microsoft' : 'Local'}</button>
          ) : null}
          <button type="button" className="btn sm secondary" onClick={() => { close(); openSettings() }}><Icon id="i-settings" /> Settings</button>
          <button type="button" className="btn sm secondary" onClick={() => { close(); openAccountAdd() }}>Add account</button>
        </div>
      </details>
      <button type="button" className={'btn sm purrlix-settings-gear ' + (settingsOpen ? 'primary' : 'secondary')} aria-label="Settings" title="Settings" aria-current={settingsOpen ? "page" : undefined} onClick={openSettings}>
        <Icon id="i-settings" />
      </button>
    </div>
  )
}
