import '../styles/pixel/zero-desktop.css'
import { useEffect, useRef, useState } from 'react'
import { PurrlixHeaderAccount } from './PurrlixHeaderAccount'
import { ZeroFriendsPortal } from '../screens/ZeroFriendsPortal'
import { openUrl } from '../ipc/commands'
import type { ScreenId } from '../state/ui'

const ZERO_DISCORD = 'https://discord.gg/2Avv5EYuk'
const destinations = [['play','Home'],['builds','Versions'],['mods','Browse'],['skins','Wardrobe'],['myservers','Servers']] as const

export function ZeroDesktopNav({ screen, navigate }: { screen: ScreenId; navigate: (s: ScreenId) => void }) {
  const [social, setSocial] = useState(false)
  const region = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!social) return
    const onPointer = (event: PointerEvent) => {
      if (event.target instanceof Node && !region.current?.contains(event.target)) setSocial(false)
    }
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      setSocial(false)
      trigger.current?.focus()
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onEscape, true)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onEscape, true)
    }
  }, [social])
  const go = (s: ScreenId) => { setSocial(false); navigate(s) }
  return (
    <header className="topbar zero-navigation zero-desktop-nav" aria-label="Zero Client navigation">
      <nav aria-label="Launcher pages">
        {destinations.map(([s, label]) => (
          <button key={s} type="button" aria-current={screen === s ? 'page' : undefined} onClick={() => go(s)}>{label}</button>
        ))}
      </nav>
      <div className="zero-top-actions">
        <div ref={region} className="zero-social">
          <button ref={trigger} type="button" className="zero-icon-button zero-social-trigger" title="Zero Friends & Chat" aria-label="Social, Zero Friends & Chat" aria-expanded={social} aria-controls={social ? 'zero-social-panel' : undefined}
            onClick={() => setSocial(open => !open)}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><path d="M3 19v-1a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v1M17 14a4 4 0 0 1 4 4v1M16 5a3 3 0 0 1 0 6" /><circle cx="9" cy="8" r="3" /></svg><span>Social</span>
          </button>
          {social && (
            <section id="zero-social-panel" className="zero-social-panel" aria-label="Friends and chat">
              <div className="zero-social-bar">
                <strong>Zero Friends &amp; Chat</strong>
                <button type="button" onClick={() => go('friends')}>Open full view</button>
                <button type="button" className="zero-icon-button" aria-label="Close Social" onClick={() => { setSocial(false); trigger.current?.focus() }}>×</button>
              </div>
              {screen !== 'friends' ? <ZeroFriendsPortal compact /> : <p>Friends and chat are open in the main window.</p>}
            </section>
          )}
        </div>
        <button
          type="button" className="zero-icon-button zero-community-button" title="Discord community" aria-label="Discord community"
          onClick={() => void openUrl(ZERO_DISCORD)}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M5.5 6.8C7 6 8.5 5.5 10 5.3l.5 1.1a13 13 0 0 1 3 0l.5-1.1c1.5.2 3 .7 4.5 1.5 1.6 2.7 2.4 5.4 2.2 8.7a14 14 0 0 1-4.3 2.2l-1-1.6m-7.8 1.6a14 14 0 0 1-4.3-2.2c-.2-3.3.6-6 2.2-8.7m2.1 10.9 1-1.6m-1.8-.7c3.4 1.7 7 1.7 10.4 0" /><circle cx="9" cy="12.2" r=".8" /><circle cx="15" cy="12.2" r=".8" />
          </svg>
        </button>
        <PurrlixHeaderAccount openSettings={() => go('settings')} settingsOpen={screen === 'settings'} />
      </div>
    </header>
  )
}
